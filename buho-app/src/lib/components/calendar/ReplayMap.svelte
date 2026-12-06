<script lang="ts">
    /**
     * The replay: every day on one clock, a dot each, as the day race
     * plays them — and the rest of each day marked where it happened. A message
     * sent leaves the spot as a blue bubble to the right, one received lands from
     * the left in green, as in a chat; a track started lets a small note float
     * off; a Google activity pops up its service's pictogram (a spark for the
     * services without one). The marks stay where the event happened while the
     * dot moves on.
     */
    import { onMount, onDestroy, untrack } from 'svelte';
    import type { Map as MaplibreMap, IControl } from 'maplibre-gl';
    import type { MapboxOverlay } from '@deck.gl/mapbox';
    import { loadMaplibre } from '#lib/visualizations/maplibre.ts';
    import { BASEMAP_URL, quietTransform } from '#lib/visualizations/quietBasemap.ts';
    import { interpolateTurbo, rgb } from 'd3';
    import {
        DAY_MINUTES,
        TRAIL_MAX_SEG,
        dayOfYearFraction,
        sampleDots,
        sampleSources,
        sampleTrails,
        type DayRaceDataset,
    } from '#lib/visualizations/dayRaceData.ts';
    import {
        KIND_LAYER,
        markLife,
        REPLAY_KIND,
        REPLAY_LAYERS,
        SPARK_STROKES,
        DEFAULT_SPEED,
        REPLAY_SPEEDS,
        bubbleAt,
        countUpTo,
        degreesPerPixel,
        eventWindow,
        exportMultiplier,
        iconAt,
        minutesPerMs,
        speedDescription,
        speedLabel,
        sparkAt,
        markAngle,
        writeSpark,
        type ReplayDataset,
        type ReplayKind,
        type ReplayLayer,
        type ReplaySpeed,
    } from '#lib/calendar/replay.ts';
    import { moduleById } from '#lib/data/modules.ts';
    import { themeStore, type Theme } from '#lib/stores/themeStore.svelte.ts';
    import { hexToRgb, peakColor } from '#lib/visualizations/themeColors.ts';
    import { categoricalColor, sentColor } from '#lib/utils/dimensionColors.ts';
    import { trackControl } from '#lib/analytics.ts';
    import ShareMenu from '#lib/components/ShareMenu.svelte';
    import { clipDurationMs, type ShareSource } from '#lib/export/index.ts';
    import ReplayStrip from './ReplayStrip.svelte';
    import {
        ICON_DEF_SIZE,
        REPLAY_ICON_MAPPING,
        drawReplayIconAtlas,
        iconDef,
        type ReplayIcon,
    } from '#lib/visualizations/replayIcons.ts';
    import {
        ADDITIVE_BLEND,
        paintHalos,
        paintTrails,
        type TrailBuffers,
    } from '#lib/visualizations/replayTrails.ts';

    interface Props {
        /** The days, as tracks. */
        days: DayRaceDataset;
        /** What else happened on them: empty where only the days are played. */
        replay: ReplayDataset;
        /** The layers whose module is loaded: the ones that get a control. */
        layers: ReplayLayer[];
        /** The chart's name for analytics and the share menu's file. */
        viz?: string;
        /** The share menu's title. */
        title?: string;
    }

    let { days, replay, layers, viz = 'calendar-replay', title = 'Replay' }: Props = $props();

    // Read once: the chart's name does not change while it is on the page.
    // svelte-ignore state_referenced_locally
    const VIZ = viz;
    // Short of opaque, so the days that share a place pile up into a brighter spot.
    const DOT_ALPHA = 190;
    const DOT_RADIUS = 2.5;
    // The halo a moving dot carries, on the dark theme.
    const HALO_PX = 18;
    const HALO_DEF = iconDef('halo');
    // Strokes: the sparks.
    const STROKE_WIDTH = 1;
    // The most strokes one mark takes.
    const MARK_STROKES = SPARK_STROKES;

    /** The pictogram each kind of event pops up, if it has one. */
    const KIND_ICON: Partial<Record<number, ReplayIcon>> = {
        [REPLAY_KIND.sent]: 'bubble-sent',
        [REPLAY_KIND.received]: 'bubble-received',
        [REPLAY_KIND.play]: 'note',
        [REPLAY_KIND.search]: 'search',
        [REPLAY_KIND.youtube]: 'youtube',
        [REPLAY_KIND.maps]: 'maps',
    };
    const KIND_ICON_DEF = KIND_LAYER.map((_, kind) => {
        const icon = KIND_ICON[kind];
        return icon ? iconDef(icon) : null;
    });

    const reducedMotion =
        typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

    let clockMin = $state(0);
    let playing = $state(false);
    let speed = $state<ReplaySpeed>(DEFAULT_SPEED);
    const speedIndex = $derived(REPLAY_SPEEDS.indexOf(speed));
    let shown = $state<Record<ReplayLayer, boolean>>({
        messages: true,
        listening: true,
        activity: true,
    });
    let visible = $state(false);
    let ready = $state(false);

    /** The layers drawn: loaded, and not switched off. */
    const drawn = $derived(REPLAY_LAYERS.filter((layer) => layers.includes(layer) && shown[layer]));

    const pad = (n: number) => String(n).padStart(2, '0');
    // The seconds show only when they move slowly enough to read.
    const clockLabel = $derived.by(() => {
        const total = (4 * 3600 + Math.floor(clockMin * 60)) % (DAY_MINUTES * 60);
        const hm = `${pad(Math.floor(total / 3600))}:${pad(Math.floor(total / 60) % 60)}`;
        return speed <= 60 ? `${hm}:${pad(total % 60)}` : hm;
    });

    /** Everything each layer has marked since 04:00, every day together. */
    const counts = $derived(
        Object.fromEntries(
            REPLAY_LAYERS.map((layer) => [layer, countUpTo(replay.minutes[layer], clockMin)])
        ) as Record<ReplayLayer, number>
    );

    /** The categorical palette's green: the other side of a conversation, here. */
    const receivedGreen = () => categoricalColor(5);
    const receivedFill = $derived.by(() => {
        void themeStore.theme;
        return receivedGreen();
    });

    const colors = $derived.by(() => {
        void themeStore.theme;
        return {
            dot: hexToRgb(peakColor('positions')),
            messages: hexToRgb(peakColor('messages')),
            // The two sides of a conversation: you in the messages colour,
            // everyone else in the palette's green, which stands out on the
            // map as much as the blue does.
            sent: hexToRgb(sentColor()),
            received: hexToRgb(receivedGreen()),
            listening: hexToRgb(peakColor('listening')),
            activity: hexToRgb(peakColor('activity')),
        };
    });

    /* ------------------------------------------------------------ dot colour */

    /**
     * What a dot's colour says. `source`: which device recorded the stretch it
     * is moving on (a watch moves at another resolution from a phone, and the
     * colour says which you are watching). `flat`: one colour for every day,
     * the recorder's own. `doy`: where the day falls in its year. `date`: where
     * it falls between the first day and the last.
     */
    type ColorMode = 'source' | 'flat' | 'doy' | 'date';
    const COLOR_MODES: { id: ColorMode; label: string }[] = [
        { id: 'source', label: 'Source' },
        { id: 'flat', label: 'Flat' },
        { id: 'doy', label: 'Day of year' },
        { id: 'date', label: 'Date' },
    ];
    let colorMode = $state<ColorMode>('source');

    // The watch in a categorical hue unrelated to the positions colour, so the
    // two recorders tell apart.
    const garminRgb = $derived(hexToRgb(categoricalColor(6)));

    /** Which recorders the days hold keyframes from. */
    const providers = $derived.by(() => {
        let garmin = false;
        let phone = false;
        for (const track of days.tracks) {
            for (let i = 0; i < track.garmin.length; i++) {
                if (track.garmin[i]) garmin = true;
                else phone = true;
                if (garmin && phone) return { garmin, phone };
            }
        }
        return { garmin, phone };
    });

    /** Colouring by recorder says nothing when there is only one. */
    const hasBothSources = $derived(providers.garmin && providers.phone);

    /** The flat colour: whoever recorded the days, so a watch-only import isn't painted as the phone. */
    const flatRgb = $derived(providers.garmin && !providers.phone ? garminRgb : colors.dot);

    /** Days the watch recorded any part of, for the source key. */
    const sourceCounts = $derived.by(() => {
        let garmin = 0;
        for (const track of days.tracks) if (track.garmin.some((g) => g === 1)) garmin += 1;
        return { garmin, phone: days.tracks.length - garmin };
    });

    const dayMs = (day: string) => {
        const [y, m, d] = day.split('-').map(Number);
        return Date.UTC(y, m - 1, d);
    };
    const MONTHS = [
        'Jan',
        'Feb',
        'Mar',
        'Apr',
        'May',
        'Jun',
        'Jul',
        'Aug',
        'Sep',
        'Oct',
        'Nov',
        'Dec',
    ];
    const monthYear = (day: string) => `${MONTHS[+day.slice(5, 7) - 1]} ${day.slice(0, 4)}`;

    /** The Turbo scale as a CSS gradient, for its key. */
    const TURBO_GRADIENT = (() => {
        const stops: string[] = [];
        for (let i = 0; i <= 16; i++)
            stops.push(`${interpolateTurbo(i / 16)} ${Math.round((i / 16) * 100)}%`);
        return `linear-gradient(to right, ${stops.join(', ')})`;
    })();

    /** The ends of the Turbo scale's key, in the modes that colour by date. */
    const scaleLabels = $derived.by(() => {
        const tracks = days.tracks;
        if (colorMode === 'doy') return { lo: 'Jan', hi: 'Dec' };
        if (colorMode === 'date' && tracks.length)
            return { lo: monthYear(tracks[0].day), hi: monthYear(tracks[tracks.length - 1].day) };
        return null;
    });

    /** Each day's colour on the Turbo scale, in the modes that colour by date. */
    const turbo = $derived.by(() => {
        if (colorMode !== 'doy' && colorMode !== 'date') return null;
        const tracks = days.tracks;
        const lo = tracks.length ? dayMs(tracks[0].day) : 0;
        const span = tracks.length ? dayMs(tracks[tracks.length - 1].day) - lo : 0;
        const out = new Uint8Array(tracks.length * 3);
        tracks.forEach((track, i) => {
            const f =
                colorMode === 'doy'
                    ? dayOfYearFraction(track.day)
                    : span > 0
                      ? (dayMs(track.day) - lo) / span
                      : 0;
            const c = rgb(interpolateTurbo(f));
            out[i * 3] = c.r;
            out[i * 3 + 1] = c.g;
            out[i * 3 + 2] = c.b;
        });
        return out;
    });

    // Source is the default, but with one recorder its button is hidden and
    // the mode would draw as the flat colour anyway: say so.
    $effect(() => {
        if (!hasBothSources && colorMode === 'source') colorMode = 'flat';
    });

    let container = $state<HTMLDivElement | null>(null);
    let map: MaplibreMap | null = null;
    let overlay: MapboxOverlay | null = null;
    let appliedTheme: Theme | null = null;
    let destroyed = false;

    let ScatterplotLayerCtor: (new (props: unknown) => unknown) | null = null;
    let LineLayerCtor: (new (props: unknown) => unknown) | null = null;
    let IconLayerCtor: (new (props: unknown) => unknown) | null = null;
    let iconAtlas: HTMLCanvasElement | null = null;

    // Per-frame deck.gl buffers. The dots are reallocated with the days; the
    // marks grow to the most a frame has needed so far and are reused after.
    let dotPositions = new Float32Array(0);
    let dotColors = new Uint8Array(0);
    // The trail behind each dot, in the dot's colour: the line, and the band
    // under it, painted from each segment's age.
    let trackRgb = new Uint8Array(0);
    // Which recorder each dot is moving on, in source mode: it can change mid-day.
    let dotSources = new Uint8Array(0);
    let trailSrc = new Float32Array(0);
    let trailDst = new Float32Array(0);
    let trailAges = new Float32Array(0);
    let trailCore: TrailBuffers = { colors: new Uint8Array(0), widths: new Float32Array(0) };
    let trailGlow: TrailBuffers = { colors: new Uint8Array(0), widths: new Float32Array(0) };
    let haloColors = new Uint8Array(0);
    let haloDefs = new Float32Array(0);
    // The pictograms: bubbles, notes and Google services.
    let iconPositions = new Float32Array(0);
    let iconSizes = new Float32Array(0);
    let iconOffsets = new Float32Array(0);
    let iconColors = new Uint8Array(0);
    let iconDefs = new Float32Array(0);
    // The strokes: the sparks.
    let strokeSrc = new Float32Array(0);
    let strokeDst = new Float32Array(0);
    let strokeColors = new Uint8Array(0);
    let iconCount = 0;
    let strokeCount = 0;

    function reserveMarks(n: number) {
        if (n <= iconSizes.length) return;
        const size = Math.max(1024, 2 ** Math.ceil(Math.log2(n)));
        iconPositions = new Float32Array(size * 2);
        iconSizes = new Float32Array(size);
        iconOffsets = new Float32Array(size * 2);
        iconColors = new Uint8Array(size * 4);
        iconDefs = new Float32Array(size * ICON_DEF_SIZE);
        strokeSrc = new Float32Array(size * MARK_STROKES * 2);
        strokeDst = new Float32Array(size * MARK_STROKES * 2);
        strokeColors = new Uint8Array(size * MARK_STROKES * 4);
    }

    /** Colour `count` strokes from `slot` on. */
    function paintStrokes(slot: number, count: number, rgb: number[], alpha: number) {
        const a = Math.round(alpha * 255);
        for (let q = 0; q < count; q++) {
            const c = (slot + q) * 4;
            strokeColors[c] = rgb[0];
            strokeColors[c + 1] = rgb[1];
            strokeColors[c + 2] = rgb[2];
            strokeColors[c + 3] = a;
        }
    }

    function pushIcon(
        kind: number,
        lon: number,
        lat: number,
        size: number,
        dx: number,
        dy: number,
        rgb: number[],
        alpha: number
    ) {
        const def = KIND_ICON_DEF[kind];
        if (!def) return;
        const k = iconCount;
        iconPositions[k * 2] = lon;
        iconPositions[k * 2 + 1] = lat;
        iconSizes[k] = size;
        iconOffsets[k * 2] = dx;
        iconOffsets[k * 2 + 1] = dy;
        iconColors[k * 4] = rgb[0];
        iconColors[k * 4 + 1] = rgb[1];
        iconColors[k * 4 + 2] = rgb[2];
        iconColors[k * 4 + 3] = Math.round(alpha * 255);
        iconDefs.set(def, k * ICON_DEF_SIZE);
        iconCount++;
    }

    /** Each dot, and its trail, in the colour its mode gives it at `t`. */
    function paintDots(t: number) {
        const n = days.tracks.length;
        // Read once: these are signals, and the loop runs for every day.
        const mode = colorMode;
        const scale = turbo;
        const flat = flatRgb;
        const phone = colors.dot;
        const watch = garminRgb;
        if (mode === 'source') sampleSources(days.tracks, t, dotSources);
        for (let i = 0; i < n; i++) {
            let r: number, g: number, b: number;
            if (scale) {
                r = scale[i * 3];
                g = scale[i * 3 + 1];
                b = scale[i * 3 + 2];
            } else {
                [r, g, b] =
                    mode === 'source' && dotSources[i] ? watch : mode === 'source' ? phone : flat;
            }
            dotColors[i * 4] = r;
            dotColors[i * 4 + 1] = g;
            dotColors[i * 4 + 2] = b;
            dotColors[i * 4 + 3] = DOT_ALPHA;
            trackRgb[i * 3] = r;
            trackRgb[i * 3 + 1] = g;
            trackRgb[i * 3 + 2] = b;
        }
    }

    /** Every mark still on screen at the clock, written into the mark buffers. */
    function collectMarks(t: number) {
        const { events } = replay;
        const life = markLife(minutesPerMs(speed));
        const [lo, hi] = eventWindow(events.minute, t - life, t);
        reserveMarks(hi - lo);
        const perPixel = map ? degreesPerPixel(map.getZoom()) : 0;
        // Read once: these are signals, and the loop below can run tens of
        // thousands of times a frame.
        const kindOn = KIND_LAYER.map((layer) => drawn.includes(layer));
        const palette = colors;
        iconCount = 0;
        strokeCount = 0;
        for (let i = lo; i < hi; i++) {
            const kind = events.kind[i] as ReplayKind;
            if (!kindOn[kind]) continue;
            const age = (t - events.minute[i]) / life;
            const rgb = palette[KIND_LAYER[kind]];
            const lon = events.lon[i];
            const lat = events.lat[i];
            if (kind === REPLAY_KIND.sent || kind === REPLAY_KIND.received) {
                const sent = kind === REPLAY_KIND.sent;
                const b = bubbleAt(sent, age);
                const side = sent ? palette.sent : palette.received;
                pushIcon(kind, lon, lat, b.size, b.dx, b.dy, side, b.alpha);
            } else if (kind === REPLAY_KIND.activity) {
                const spark = sparkAt(age, markAngle(i));
                writeSpark(
                    lon,
                    lat,
                    spark.dx,
                    spark.dy,
                    spark.inner,
                    spark.outer,
                    perPixel,
                    strokeSrc,
                    strokeDst,
                    strokeCount
                );
                paintStrokes(strokeCount, SPARK_STROKES, rgb, spark.alpha);
                strokeCount += SPARK_STROKES;
            } else {
                const icon = iconAt(age, markAngle(i));
                pushIcon(kind, lon, lat, icon.size, icon.dx, icon.dy, rgb, icon.alpha);
            }
        }
    }

    /** One of the trail's two layers: its line, or the band under it. */
    function trailLayer(id: string, look: TrailBuffers, additive: boolean) {
        return new LineLayerCtor!({
            id,
            data: {
                length: days.tracks.length * TRAIL_MAX_SEG,
                attributes: {
                    getSourcePosition: { value: trailSrc, size: 2 },
                    getTargetPosition: { value: trailDst, size: 2 },
                    getColor: { value: look.colors, size: 4 },
                    getWidth: { value: look.widths, size: 1 },
                },
            },
            widthUnits: 'pixels',
            parameters: additive ? ADDITIVE_BLEND : {},
            pickable: false,
        });
    }

    function makeLayers(): unknown[] {
        if (!ScatterplotLayerCtor || !LineLayerCtor) return [];
        const dark = themeStore.theme === 'dark';
        // A fresh `data` wrapper each frame makes deck.gl upload the mutated
        // buffers again. The trails go first, then the marks, then the dots, and
        // the halos over them light the moving ones up. On the dark theme the
        // band and the halos add their light.
        return [
            trailLayer('replay-trail-glow', trailGlow, dark),
            trailLayer('replay-trails', trailCore, false),
            new LineLayerCtor({
                id: 'replay-strokes',
                data: {
                    length: strokeCount,
                    attributes: {
                        getSourcePosition: { value: strokeSrc, size: 2 },
                        getTargetPosition: { value: strokeDst, size: 2 },
                        getColor: { value: strokeColors, size: 4 },
                    },
                },
                getWidth: STROKE_WIDTH,
                widthUnits: 'pixels',
                pickable: false,
            }),
            iconAtlas &&
                IconLayerCtor &&
                new IconLayerCtor({
                    id: 'replay-icons',
                    data: {
                        length: iconCount,
                        attributes: {
                            getPosition: { value: iconPositions, size: 2 },
                            getSize: { value: iconSizes, size: 1 },
                            getPixelOffset: { value: iconOffsets, size: 2 },
                            getColor: { value: iconColors, size: 4 },
                            // Written from the mapping, not looked up per icon. Under
                            // the attribute's own name: given as `getIcon`, deck.gl
                            // would run each value through its icon lookup.
                            instanceIconDefs: { value: iconDefs, size: ICON_DEF_SIZE },
                        },
                    },
                    iconAtlas,
                    iconMapping: REPLAY_ICON_MAPPING,
                    sizeUnits: 'pixels',
                    billboard: true,
                    pickable: false,
                }),
            new ScatterplotLayerCtor({
                id: 'replay-dots',
                data: {
                    length: days.tracks.length,
                    attributes: {
                        getPosition: { value: dotPositions, size: 2 },
                        getFillColor: { value: dotColors, size: 4 },
                    },
                },
                radiusUnits: 'pixels',
                getRadius: DOT_RADIUS,
                radiusMinPixels: 1,
                pickable: false,
            }),
            iconAtlas &&
                IconLayerCtor &&
                dark &&
                new IconLayerCtor({
                    id: 'replay-halos',
                    data: {
                        length: days.tracks.length,
                        attributes: {
                            getPosition: { value: dotPositions, size: 2 },
                            getColor: { value: haloColors, size: 4 },
                            instanceIconDefs: { value: haloDefs, size: ICON_DEF_SIZE },
                        },
                    },
                    iconAtlas,
                    iconMapping: REPLAY_ICON_MAPPING,
                    getSize: HALO_PX,
                    sizeUnits: 'pixels',
                    billboard: true,
                    parameters: ADDITIVE_BLEND,
                    pickable: false,
                }),
        ];
    }

    function renderFrame() {
        if (!overlay) return;
        if (days.tracks.length) {
            const t = clockMin;
            sampleDots(days.tracks, t, dotPositions);
            // Before the trails, which take each dot's colour.
            paintDots(t);
            const n = days.tracks.length;
            const theme = themeStore.theme;
            sampleTrails(days.tracks, t, trailSrc, trailDst, trailAges);
            paintTrails(trailAges, trackRgb, n, theme, trailCore, trailGlow);
            const perPixel = map ? degreesPerPixel(map.getZoom()) : 0;
            paintHalos(trailSrc, trailDst, trailAges, trackRgb, n, perPixel, theme, haloColors);
            collectMarks(t);
        }
        overlay.setProps({ layers: makeLayers() as never });
    }

    /**
     * Whether the reader has moved the map. The days are rebuilt more than once
     * while an export settles (and again when one comes or goes): each rebuild
     * frames them anew only until the reader has taken the view over.
     */
    let moved = false;

    function frameDays() {
        if (!map || !days.bounds || moved) return;
        map.fitBounds(days.bounds, { padding: 24, animate: false });
    }

    // New days: new dots, framed unless the reader has moved the map. The clock
    // keeps its time.
    $effect(() => {
        const n = days.tracks.length;
        dotPositions = new Float32Array(n * 2);
        dotColors = new Uint8Array(n * 4);
        trackRgb = new Uint8Array(n * 3);
        dotSources = new Uint8Array(n);
        const segments = n * TRAIL_MAX_SEG;
        trailSrc = new Float32Array(segments * 2);
        trailDst = new Float32Array(segments * 2);
        trailAges = new Float32Array(segments);
        trailCore = { colors: new Uint8Array(segments * 4), widths: new Float32Array(segments) };
        trailGlow = { colors: new Uint8Array(segments * 4), widths: new Float32Array(segments) };
        haloColors = new Uint8Array(n * 4);
        haloDefs = new Float32Array(n * ICON_DEF_SIZE);
        for (let i = 0; i < n; i++) haloDefs.set(HALO_DEF, i * ICON_DEF_SIZE);
        untrack(frameDays);
    });

    // Redraw a still frame whenever what it shows changes.
    $effect(() => {
        void days;
        void replay;
        void drawn;
        void colors;
        void turbo;
        void flatRgb;
        void colorMode;
        // How long a mark lingers depends on the speed.
        void speed;
        if (!playing) untrack(renderFrame);
    });

    let rafId = 0;
    let lastTs = 0;
    function frame(ts: number) {
        if (!playing) {
            rafId = 0;
            return;
        }
        const dt = lastTs ? ts - lastTs : 0;
        lastTs = ts;
        clockMin += Math.min(dt, 100) * minutesPerMs(speed);
        if (clockMin >= DAY_MINUTES) clockMin -= DAY_MINUTES;
        renderFrame();
        rafId = requestAnimationFrame(frame);
    }

    // Off screen, the loop idles; scrolled back into view, it carries on.
    $effect(() => {
        const go = playing && visible && ready && days.tracks.length > 0;
        if (go && !rafId) {
            lastTs = 0;
            rafId = requestAnimationFrame(frame);
        } else if (!go && rafId) {
            cancelAnimationFrame(rafId);
            rafId = 0;
        }
    });

    function scrub(value: number) {
        playing = false;
        clockMin = Math.max(0, Math.min(value, DAY_MINUTES - 0.01));
        renderFrame();
    }

    onMount(() => {
        const observer = new IntersectionObserver(
            (entries) => (visible = entries[0].isIntersecting),
            { threshold: 0.1 }
        );
        if (container) observer.observe(container);

        void (async () => {
            const [maplibre, deckMapbox, deckLayers] = await Promise.all([
                loadMaplibre(),
                import('@deck.gl/mapbox'),
                import('@deck.gl/layers'),
            ]);
            if (destroyed || !container) return;

            ScatterplotLayerCtor = deckLayers.ScatterplotLayer as unknown as new (
                props: unknown
            ) => unknown;
            LineLayerCtor = deckLayers.LineLayer as unknown as new (props: unknown) => unknown;
            IconLayerCtor = deckLayers.IconLayer as unknown as new (props: unknown) => unknown;
            iconAtlas = drawReplayIconAtlas();

            const theme = themeStore.theme;
            appliedTheme = theme;
            map = new maplibre.Map({
                container,
                style: BASEMAP_URL[theme],
                transformStyle: quietTransform,
                // Kept for the share button, as in the day race: without it the
                // basemap's pixels are gone by the time an export reads them.
                canvasContextAttributes: {
                    antialias: false,
                    powerPreference: 'high-performance',
                    failIfMajorPerformanceCaveat: false,
                    desynchronized: false,
                    preserveDrawingBuffer: true,
                },
            });
            map.dragRotate.disable();
            map.touchZoomRotate.disableRotation();
            const nav = new maplibre.NavigationControl({ showCompass: false });
            map.addControl(nav, 'top-right');
            (nav as unknown as { _container?: HTMLElement })._container?.setAttribute(
                'data-export-hide',
                ''
            );
            overlay = new deckMapbox.MapboxOverlay({
                interleaved: false,
                layers: makeLayers() as never,
            });
            map.addControl(overlay as unknown as IControl);
            // The sparks are sized in pixels from the zoom: a still
            // frame has to be redrawn as the reader zooms.
            map.on('zoom', () => {
                if (!playing) renderFrame();
            });
            // The reader takes the view over by touching the map: a wheel, a
            // press (a drag, the zoom buttons) or a key. MapLibre's own move
            // events do not say whether a wheel zoom was the reader's.
            for (const type of ['wheel', 'pointerdown', 'keydown'] as const) {
                container.addEventListener(type, () => (moved = true), { passive: true });
            }
            map.on('load', () => {
                frameDays();
                renderFrame();
            });
            ready = true;
            if (!reducedMotion) playing = true;
        })();

        return () => observer.disconnect();
    });

    onDestroy(() => {
        destroyed = true;
        if (rafId) cancelAnimationFrame(rafId);
        map?.remove();
        map = null;
        overlay = null;
    });

    // Follow the app theme: reload the basemap, keeping camera and overlay.
    $effect(() => {
        const theme = themeStore.theme;
        if (!ready || !map || theme === appliedTheme) return;
        appliedTheme = theme;
        map.setStyle(BASEMAP_URL[theme], { transformStyle: quietTransform });
    });

    /* ---------------------------------------------------------------- export */

    // A whole day in twelve seconds at the day race's pace, shorter or longer
    // with the speed picked, within the export's bounds.
    const EXPORT_BASE_MS = 12_000;
    const exportSpeed = $derived(exportMultiplier(speed));
    const EXPORT_MS = $derived(clipDurationMs(EXPORT_BASE_MS, exportSpeed));

    let clockBeforeExport = 0;
    let playingBeforeExport = false;

    function nextRepaint(): Promise<void> {
        return new Promise((resolve) => requestAnimationFrame(() => resolve()));
    }

    const shareSource = $derived<ShareSource>({
        name: VIZ,
        title,
        element: () => container,
        animation: {
            durationMs: EXPORT_MS,
            speed: exportSpeed,
            begin: () => {
                playingBeforeExport = playing;
                playing = false;
                clockBeforeExport = clockMin;
            },
            end: () => {
                clockMin = clockBeforeExport;
                renderFrame();
                playing = playingBeforeExport;
            },
            // deck.gl draws on its own loop: wait for it before calling the
            // frame done, or the recorder takes the one before.
            seek: async (t) => {
                clockMin = Math.min(t, 0.9999) * DAY_MINUTES;
                renderFrame();
                await nextRepaint();
                await nextRepaint();
            },
        },
    });

    function toggle(layer: ReplayLayer) {
        shown[layer] = !shown[layer];
        trackControl(VIZ, 'layer', `${layer}:${shown[layer] ? 'on' : 'off'}`);
    }
</script>

<div class="replay">
    <div class="controls">
        <button
            type="button"
            class="btn"
            aria-pressed={playing}
            onclick={() => {
                trackControl(VIZ, 'playback', playing ? 'pause' : 'play');
                playing = !playing;
            }}
        >
            {playing ? 'Pause' : 'Play'}
        </button>
        <!-- A notched slider: drag, click a notch, or step with the arrow keys. -->
        <div class="speed">
            <span class="speed-name" aria-hidden="true">Speed</span>
            <div class="speed-track" style:--stops={REPLAY_SPEEDS.length}>
                {#each REPLAY_SPEEDS as s, i (s)}
                    <span class="notch" class:passed={i <= speedIndex} style:--i={i}></span>
                {/each}
                <input
                    type="range"
                    min="0"
                    max={REPLAY_SPEEDS.length - 1}
                    step="1"
                    value={speedIndex}
                    aria-label="Speed"
                    aria-valuetext={speedDescription(speed)}
                    oninput={(e) => {
                        const next = REPLAY_SPEEDS[+e.currentTarget.value];
                        trackControl(VIZ, 'speed', next);
                        speed = next;
                    }}
                />
            </div>
            <span class="speed-value">{speedLabel(speed)}</span>
        </div>
        <span class="clock">{clockLabel}</span>
        <div class="spacer"></div>
        {#if layers.length}
            <div class="layers" role="group" aria-label="Layers">
                {#each REPLAY_LAYERS.filter((l) => layers.includes(l)) as layer (layer)}
                    <button
                        type="button"
                        class="layer"
                        data-module={layer}
                        aria-pressed={shown[layer]}
                        onclick={() => toggle(layer)}
                    >
                        <span class="swatch"></span>
                        {moduleById(layer).label}
                        <span class="count">{counts[layer].toLocaleString()}</span>
                    </button>
                {/each}
            </div>
        {/if}
        <ShareMenu source={shareSource} vizId={VIZ} floating={false} />
    </div>

    <div class="map-shell">
        <div class="map" bind:this={container}></div>
    </div>

    <ReplayStrip
        quarters={replay.quarters}
        layers={drawn}
        minute={clockMin}
        label={clockLabel}
        onScrub={(minute) => {
            trackControl(VIZ, 'scrub', 'drag');
            scrub(minute);
        }}
    />

    <div class="dots">
        <div class="modes" role="group" aria-label="Dot colour">
            <span class="modes-name" aria-hidden="true">Dots</span>
            {#each COLOR_MODES.filter((m) => m.id !== 'source' || hasBothSources) as mode (mode.id)}
                <button
                    type="button"
                    class="mode"
                    aria-pressed={colorMode === mode.id}
                    onclick={() => {
                        trackControl(VIZ, 'color-mode', mode.id);
                        colorMode = mode.id;
                    }}
                >
                    {mode.label}
                </button>
            {/each}
        </div>
        {#if scaleLabels}
            <div class="scale">
                <span>{scaleLabels.lo}</span>
                <span class="scale-bar" style:background={TURBO_GRADIENT}></span>
                <span>{scaleLabels.hi}</span>
            </div>
        {:else if colorMode === 'source' && hasBothSources}
            <div class="scale">
                <span class="key" style:background="rgb({garminRgb.join(' ')})"></span>
                <span>Garmin · {sourceCounts.garmin.toLocaleString()}</span>
                <span class="key" style:background="rgb({colors.dot.join(' ')})"></span>
                <span>Phone · {sourceCounts.phone.toLocaleString()}</span>
            </div>
        {/if}
    </div>

    <ul class="legend" class:still={reducedMotion}>
        <li>
            <svg viewBox="0 0 20 20" aria-hidden="true">
                <circle class="dot" data-module="positions" cx="10" cy="10" r="2.5" />
            </svg>
            One dot per day · {days.tracks.length.toLocaleString()} days
        </li>
        {#if layers.includes('messages')}
            <li data-module="messages">
                <svg viewBox="0 0 20 20" aria-hidden="true">
                    <circle class="dot" data-module="positions" cx="10" cy="10" r="2.5" />
                    <g class="glyph bubble sent">
                        <rect x="12" y="3" width="7" height="5" rx="1.8" />
                        <path d="M13 7 11.5 9.5 15 8Z" />
                    </g>
                </svg>
                Message sent: a blue bubble leaves to the right
            </li>
            <li data-module="messages">
                <svg viewBox="0 0 20 20" aria-hidden="true">
                    <circle class="dot" data-module="positions" cx="10" cy="10" r="2.5" />
                    <g class="glyph bubble received" style:fill={receivedFill}>
                        <rect x="1" y="3" width="7" height="5" rx="1.8" />
                        <path d="M7 7 8.5 9.5 5 8Z" />
                    </g>
                </svg>
                Message received: a green bubble comes in from the left
            </li>
        {/if}
        {#if layers.includes('listening')}
            <li data-module="listening">
                <svg viewBox="0 0 20 20" aria-hidden="true">
                    <circle class="dot" data-module="positions" cx="10" cy="10" r="2.5" />
                    <g class="glyph icon">
                        <ellipse
                            cx="14"
                            cy="8.6"
                            rx="1.9"
                            ry="1.4"
                            transform="rotate(-22 14 8.6)"
                        />
                        <path class="line" d="M15.6 8.2V2.6q.6 1.7 2.4 2.4" />
                    </g>
                </svg>
                Music: each track lets a small note float off
            </li>
        {/if}
        {#if layers.includes('activity')}
            <li data-module="activity">
                <svg class="wide" viewBox="0 0 56 14" aria-hidden="true">
                    <g class="glyph icon">
                        <circle class="line" cx="5.5" cy="5.5" r="3.2" />
                        <path class="line" d="m8 8 3 3" />
                        <path d="m19 3 7 4-7 4Z" />
                        <path
                            d="M37 12.5 33.9 8.2a3.6 3.6 0 1 1 6.2 0ZM37 4.4a1.4 1.4 0 1 0 0 2.8 1.4 1.4 0 0 0 0-2.8Z"
                            fill-rule="evenodd"
                        />
                        <path class="line" d="m47 4 1.5 1.5m4 0L54 4m-7 6 1.5-1.5m4 0L54 10" />
                    </g>
                </svg>
                {moduleById('activity').label}: Search, YouTube, Maps, and a spark for the rest
            </li>
        {/if}
    </ul>
</div>

<style>
    .replay {
        display: flex;
        flex-direction: column;
        gap: 0.75rem;
    }

    .controls {
        display: flex;
        align-items: center;
        gap: 0.6rem;
        flex-wrap: wrap;
    }

    .layers {
        display: flex;
        gap: 0.3rem;
        flex-wrap: wrap;
    }

    .spacer {
        flex: 1;
    }

    .speed {
        display: inline-flex;
        align-items: center;
        gap: 0.5rem;
        font-size: var(--text-small);
        color: hsl(var(--muted-foreground));
    }

    .speed-value {
        min-width: 5.2em;
        color: hsl(var(--foreground));
        font-variant-numeric: tabular-nums;
    }

    /* The notches sit under the thumb's centre at each stop: inset by half
       the thumb at both ends, as the native track insets them. */
    .speed-track {
        --thumb: 14px;
        position: relative;
        width: 150px;
        height: 22px;
        display: flex;
        align-items: center;
    }

    .speed-track::before {
        content: '';
        position: absolute;
        left: calc(var(--thumb) / 2);
        right: calc(var(--thumb) / 2);
        height: 2px;
        border-radius: var(--radius-pill);
        background: hsl(var(--muted-foreground) / 0.3);
    }

    .notch {
        position: absolute;
        left: calc(var(--thumb) / 2 + (100% - var(--thumb)) * var(--i) / (var(--stops) - 1));
        width: 5px;
        height: 5px;
        border-radius: 50%;
        transform: translateX(-50%);
        background: hsl(var(--muted-foreground) / 0.5);
        pointer-events: none;
    }

    .notch.passed {
        background: hsl(var(--foreground) / 0.8);
    }

    .speed-track input {
        position: relative;
        width: 100%;
        height: 100%;
        margin: 0;
        -webkit-appearance: none;
        appearance: none;
        background: transparent;
        cursor: pointer;
    }

    .speed-track input::-webkit-slider-thumb {
        -webkit-appearance: none;
        appearance: none;
        width: var(--thumb);
        height: var(--thumb);
        border-radius: 50%;
        background: hsl(var(--foreground));
        box-shadow: 0 0 0 3px hsl(var(--background));
    }

    .speed-track input::-moz-range-thumb {
        width: var(--thumb);
        height: var(--thumb);
        border: none;
        border-radius: 50%;
        background: hsl(var(--foreground));
        box-shadow: 0 0 0 3px hsl(var(--background));
    }

    .speed-track input:focus-visible {
        outline: none;
    }

    .speed-track input:focus-visible::-webkit-slider-thumb {
        box-shadow: 0 0 0 3px hsl(var(--ring) / 0.7);
    }

    .speed-track input:focus-visible::-moz-range-thumb {
        box-shadow: 0 0 0 3px hsl(var(--ring) / 0.7);
    }

    .clock {
        min-width: 4.6em;
        font-size: var(--text-body);
        font-weight: 600;
        color: hsl(var(--foreground));
        font-variant-numeric: tabular-nums;
    }

    .btn,
    .layer {
        border: 1px solid hsl(var(--border));
        background: hsl(var(--secondary) / 0.45);
        color: hsl(var(--foreground));
        border-radius: var(--radius-pill);
        padding: 0.35rem 0.8rem;
        font: inherit;
        font-size: var(--text-body);
        cursor: pointer;
    }

    .layer {
        display: inline-flex;
        align-items: center;
        gap: 0.4rem;
        padding: 0.3rem 0.7rem;
        font-size: var(--text-small);
    }

    .layer[aria-pressed='true'] {
        border-color: var(--module-accent);
    }

    .layer[aria-pressed='false'] {
        color: hsl(var(--muted-foreground));
        background: transparent;
    }

    .swatch {
        width: 0.6rem;
        height: 0.6rem;
        border-radius: 50%;
        background: var(--module-peak);
        flex: none;
    }

    .layer[aria-pressed='false'] .swatch {
        opacity: 0.25;
    }

    .count {
        color: hsl(var(--muted-foreground));
        font-variant-numeric: tabular-nums;
    }

    .map-shell {
        height: clamp(420px, 68vh, 760px);
        border-radius: var(--radius-md);
        overflow: hidden;
        border: 1px solid hsl(var(--border));
    }

    .map {
        width: 100%;
        height: 100%;
    }

    .dots {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 0.5rem 1.25rem;
    }

    .modes {
        display: inline-flex;
        align-items: center;
        gap: 0.3rem;
        flex-wrap: wrap;
    }

    .modes-name {
        margin-right: 0.2rem;
        font-size: var(--text-small);
        color: hsl(var(--muted-foreground));
    }

    .mode {
        border: 1px solid hsl(var(--border));
        background: transparent;
        color: hsl(var(--muted-foreground));
        border-radius: var(--radius-pill);
        padding: 0.2rem 0.65rem;
        font: inherit;
        font-size: var(--text-small);
        cursor: pointer;
    }

    .mode[aria-pressed='true'] {
        border-color: hsl(var(--foreground) / 0.6);
        background: hsl(var(--secondary));
        color: hsl(var(--foreground));
    }

    .scale {
        display: flex;
        align-items: center;
        gap: 0.5rem;
        flex: 1;
        min-width: 14rem;
        font-size: var(--text-label);
        color: hsl(var(--muted-foreground));
        font-variant-numeric: tabular-nums;
        white-space: nowrap;
    }

    .scale-bar {
        flex: 1;
        height: 8px;
        border-radius: var(--radius-pill);
        border: 1px solid hsl(var(--border));
    }

    .key {
        width: 0.6rem;
        height: 0.6rem;
        border-radius: 2px;
        flex: none;
    }

    .legend {
        display: flex;
        flex-wrap: wrap;
        gap: 0.4rem 1.25rem;
        margin: 0;
        padding: 0;
        list-style: none;
        font-size: var(--text-label);
        color: hsl(var(--muted-foreground));
    }

    .legend li {
        display: inline-flex;
        align-items: center;
        gap: 0.35rem;
    }

    .legend svg {
        width: 20px;
        height: 20px;
        flex: none;
    }

    .legend svg.wide {
        width: 56px;
        height: 14px;
    }

    .dot {
        fill: var(--module-peak);
    }

    .glyph {
        fill: var(--module-peak);
        transform-box: fill-box;
        transform-origin: center;
    }

    .glyph .line {
        fill: none;
        stroke: var(--module-peak);
        stroke-width: 1.3;
        stroke-linecap: round;
        stroke-linejoin: round;
    }

    .sent {
        animation: leave 1.6s ease-out infinite;
    }

    .received {
        animation: land 1.6s ease-in infinite;
    }

    .icon {
        animation: pop 1.6s linear infinite;
    }

    .still .glyph {
        animation: none;
    }

    @keyframes leave {
        from {
            transform: translateX(-2px) scale(0.75);
            opacity: 1;
        }
        to {
            transform: translateX(1px) scale(1.15);
            opacity: 0;
        }
    }

    @keyframes land {
        0% {
            transform: translateX(-3px) scale(1.15);
            opacity: 0;
        }
        70% {
            opacity: 1;
        }
        100% {
            transform: translateX(0) scale(0.75);
            opacity: 0;
        }
    }

    @keyframes pop {
        from {
            transform: scale(0.6);
            opacity: 1;
        }
        25% {
            transform: scale(1);
        }
        to {
            transform: scale(1);
            opacity: 0;
        }
    }
</style>
