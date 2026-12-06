<script lang="ts">
    /**
     * Spotify Mapped: every track played, message sent or received and Google
     * activity, a mark where you were when it happened, on a basemap with no
     * labels.
     *
     * Each module has its bar below the map, its marks in view a stretch per
     * group: plays by artist, messages by conversation, activity by service.
     * The fifteen groups of a module with the most marks on screen wear a colour
     * each, every other group the muted remainder, under them. A bar names its
     * groups on hover, and a click lifts that group's marks over the rest.
     *
     * Each module can be switched off. With one left on, its marks are dots;
     * with more, each mark is its module's pictogram — a note, a chat bubble, a
     * search, a YouTube play sign, a Maps pin, a spark — so they tell apart.
     */
    import { onMount, onDestroy, untrack } from 'svelte';
    import type { Map as MaplibreMap, IControl } from 'maplibre-gl';
    import type { MapboxOverlay } from '@deck.gl/mapbox';
    import { loadMaplibre } from '#lib/visualizations/maplibre.ts';
    import { BASEMAP_URL, quietTransform } from '#lib/visualizations/quietBasemap.ts';
    import {
        assignSlots,
        combineMapped,
        layoutMarks,
        mappedBounds,
        MAPPED_LAYERS,
        MAPPED_MAX_ZOOM,
        PILE_NEIGHBOUR,
        tallyInView,
        type MappedLayer,
        type MappedSources,
        type PlacedLayers,
        type ViewBounds,
        type ViewTally,
    } from '#lib/calendar/mapped.ts';
    import { REPLAY_KIND } from '#lib/calendar/replay.ts';
    import {
        drawReplayIconAtlas,
        iconDef,
        ICON_DEF_SIZE,
        REPLAY_ICON_MAPPING,
        type ReplayIcon,
    } from '#lib/visualizations/replayIcons.ts';
    import { moduleById } from '#lib/data/modules.ts';
    import { serviceLabel } from '#lib/data/queries/activityQueries.ts';
    import { NETWORK_LABELS, type Network } from '#lib/types/messages.ts';
    import { themeStore, type Theme } from '#lib/stores/themeStore.svelte.ts';
    import { hexToRgb } from '#lib/visualizations/themeColors.ts';
    import {
        otherColor,
        remainderColor,
        wideCategoricalColor,
        WIDE_PALETTE_SIZE,
    } from '#lib/utils/dimensionColors.ts';
    import { trackControl } from '#lib/analytics.ts';
    import ShareMenu from '#lib/components/ShareMenu.svelte';
    import type { ShareSource } from '#lib/export/index.ts';

    interface Props {
        /** Each loaded module's rows, placed on the days' tracks. */
        placed: PlacedLayers;
        /** The rows `placed` was built from: the tooltips read their details there. */
        sources: MappedSources;
        /** The chart's name for analytics and the share menu's file. */
        viz?: string;
        /** The share menu's title. */
        title?: string;
    }

    let { placed, sources, viz = 'mapped', title = 'Spotify Mapped' }: Props = $props();

    // Read once: the chart's name does not change while it is on the page.
    // svelte-ignore state_referenced_locally
    const VIZ = viz;
    /** Groups of a module with a colour of their own. */
    const TOP = WIDE_PALETTE_SIZE;
    /**
     * The marks keep one size on screen at every zoom: a dot's radius, and a
     * pictogram's height, the least at which a note and a bubble still tell
     * apart.
     */
    const DOT_PX = 2.5;
    const ICON_PX = 11;
    /**
     * A pile's spacing (`layoutMarks`), as tight as it can be with every mark
     * still seen at the deepest zoom: dots a tenth closer than their width, so
     * each overlaps its neighbours yet a speck of map shows between every
     * three (packed any tighter, dots of one colour would fill in solid);
     * pictograms about as far apart as their ink is wide, a cell being mostly
     * margin. Zoomed out, the pile shrinks with the map and the marks close up
     * over each other.
     */
    const DOT_SPACING = (DOT_PX * 2 * 0.9) / PILE_NEIGHBOUR;
    const ICON_SPACING = (ICON_PX * 0.6) / PILE_NEIGHBOUR;
    const DOT_ALPHA = 225;
    // Everything a group picked in a bar is not.
    const DIM_ALPHA = 45;
    /** "Every other group", where a group's place would go. */
    const OTHERS = -1;

    /** How each module counts its marks and names its groups. */
    const NOUNS: Record<MappedLayer, { one: string; many: string; group: string; groups: string }> =
        {
            listening: { one: 'play', many: 'plays', group: 'artist', groups: 'artists' },
            messages: {
                one: 'message',
                many: 'messages',
                group: 'conversation',
                groups: 'conversations',
            },
            activity: {
                one: 'activity',
                many: 'activities',
                group: 'service',
                groups: 'services',
            },
        };

    /** The pictogram each kind of mark draws when more than one module is on. */
    const KIND_ICON: Record<number, ReplayIcon> = {
        [REPLAY_KIND.sent]: 'chat-sent',
        [REPLAY_KIND.received]: 'chat-received',
        [REPLAY_KIND.play]: 'note',
        [REPLAY_KIND.activity]: 'spark',
        [REPLAY_KIND.search]: 'search',
        [REPLAY_KIND.youtube]: 'youtube',
        [REPLAY_KIND.maps]: 'maps',
    };
    const SPARK_DEF = iconDef('spark');
    const KIND_DEF: Float32Array[] = [];
    for (const [kind, icon] of Object.entries(KIND_ICON)) KIND_DEF[Number(kind)] = iconDef(icon);

    const MEDIA_LABEL: Record<string, string> = {
        photo: 'Photo',
        video: 'Video',
        voice: 'Voice message',
        gif: 'GIF',
    };

    const groupName = (layer: MappedLayer, name: string) =>
        layer === 'activity' ? serviceLabel(name) : name;

    /* -------------------------------------------------------------- layers */

    /** The modules switched on, whether or not they are loaded. */
    let shown = $state<Record<MappedLayer, boolean>>({
        listening: true,
        messages: true,
        activity: true,
    });

    /** The modules loaded, in the order their bars stack. */
    const layers = $derived(MAPPED_LAYERS.filter((layer) => placed[layer]));
    const shownLayers = $derived(layers.filter((layer) => shown[layer]));
    const mapped = $derived(combineMapped(placed, shownLayers));
    /** Pictograms when the marks of more than one module share the map, dots otherwise. */
    const icons = $derived(shownLayers.filter((layer) => placed[layer]!.count > 0).length > 1);
    const bounds = $derived(mappedBounds(placed));

    /** The group picked in a bar; its place in its module's groups, or OTHERS. */
    let focus = $state<{ layer: MappedLayer; group: number } | null>(null);

    function toggle(layer: MappedLayer) {
        shown[layer] = !shown[layer];
        if (!shown[layer] && focus?.layer === layer) focus = null;
        trackControl(VIZ, 'layer', `${layer}:${shown[layer] ? 'on' : 'off'}`);
    }

    /* ------------------------------------------------------------ the view */

    /** The part of the map on screen; null until the map has one. */
    let view = $state.raw<ViewBounds | null>(null);

    /** Each loaded module's marks in view, switched on or not: a bar shows what it would add. */
    const tallies = $derived.by(() => {
        const out: Partial<Record<MappedLayer, ViewTally>> = {};
        for (const layer of layers) out[layer] = tallyInView(placed[layer]!, view, TOP);
        return out;
    });

    /**
     * Each coloured group's slot, by name, per module. Read back each time it
     * is worked out, so a group that stays on top keeps its colour as the map
     * moves.
     */
    let lastSlots: Record<MappedLayer, Map<string, number>> = {
        listening: new Map(),
        messages: new Map(),
        activity: new Map(),
    };

    /** Each group's slot, by module (its place in MAPPED_LAYERS) then group; -1 for none. */
    const slotOf = $derived.by(() => {
        const previous = untrack(() => lastSlots);
        const next = { ...previous };
        const out = MAPPED_LAYERS.map((layer) => {
            const placedLayer = placed[layer];
            const tally = tallies[layer];
            if (!placedLayer || !tally) return new Int16Array(0);
            const slots = assignSlots(
                tally.top.map((t) => placedLayer.groups[t.group]),
                previous[layer],
                TOP
            );
            next[layer] = slots;
            const slot = new Int16Array(placedLayer.groups.length).fill(-1);
            for (const t of tally.top) slot[t.group] = slots.get(placedLayer.groups[t.group]) ?? -1;
            return slot;
        });
        lastSlots = next;
        return out;
    });

    const palette = $derived.by(() => {
        void themeStore.theme;
        return {
            slots: Array.from({ length: TOP }, (_, s) => wideCategoricalColor(s)),
            remainder: remainderColor(),
            dim: otherColor(),
        };
    });

    /** The colour a group wears in the view; `layer` is its module's place in MAPPED_LAYERS. */
    const colorOf = (layer: number, group: number) => {
        const slot = slotOf[layer][group];
        return slot >= 0 ? palette.slots[slot] : palette.remainder;
    };

    /* --------------------------------------------------------------- marks */

    /**
     * The two passes, as indices into the marks: under, and on top. Unpicked,
     * the coloured groups go on top of the rest; with a group picked, its marks
     * go on top of everything else, every module's.
     */
    const passes = $derived.by(() => {
        const under: number[] = [];
        const over: number[] = [];
        const picked = focus ? MAPPED_LAYERS.indexOf(focus.layer) : -1;
        for (let i = 0; i < mapped.count; i++) {
            const layer = mapped.layer[i];
            const group = mapped.group[i];
            const colored = slotOf[layer][group] >= 0;
            const top =
                focus === null
                    ? colored
                    : layer === picked &&
                      (focus.group === OTHERS ? !colored : group === focus.group);
            (top ? over : under).push(i);
        }
        return { under: Uint32Array.from(under), over: Uint32Array.from(over) };
    });

    /**
     * Each pass's colours and pictograms, as deck.gl reads them. Kept apart
     * from the positions: deck.gl skips the upload of an attribute handed the
     * same object again, so a change to one leaves the other alone.
     */
    const styles = $derived.by(() => {
        const slotRgb = palette.slots.map(hexToRgb);
        const remainder = hexToRgb(palette.remainder);
        const dim = hexToRgb(palette.dim);
        const withIcons = icons;
        const pack = (indices: Uint32Array, dimmed: boolean) => {
            const colors = new Uint8Array(indices.length * 4);
            const defs = new Float32Array(withIcons ? indices.length * ICON_DEF_SIZE : 0);
            for (let k = 0; k < indices.length; k++) {
                const i = indices[k];
                const slot = slotOf[mapped.layer[i]][mapped.group[i]];
                const rgb = dimmed ? dim : slot >= 0 ? slotRgb[slot] : remainder;
                colors[k * 4] = rgb[0];
                colors[k * 4 + 1] = rgb[1];
                colors[k * 4 + 2] = rgb[2];
                colors[k * 4 + 3] = dimmed ? DIM_ALPHA : DOT_ALPHA;
                if (withIcons) defs.set(KIND_DEF[mapped.kind[i]] ?? SPARK_DEF, k * ICON_DEF_SIZE);
            }
            return {
                indices,
                colors: { value: colors, size: 4 },
                defs: { value: defs, size: ICON_DEF_SIZE },
            };
        };
        return {
            icons: withIcons,
            under: pack(passes.under, focus !== null),
            over: pack(passes.over, false),
        };
    });

    /** Each pass's positions, the piles as tight as its marks allow. */
    const positions = $derived.by(() => {
        const spacing = icons ? ICON_SPACING : DOT_SPACING;
        const at = (indices: Uint32Array) => {
            const value = new Float64Array(indices.length * 2);
            layoutMarks(mapped, spacing, indices, value);
            return { value, size: 2 };
        };
        return { under: at(passes.under), over: at(passes.over) };
    });

    /* -------------------------------------------------------- mark tooltip */

    let tooltip = $state<{ x: number; y: number; mark: number } | null>(null);
    let shellWidth = $state(0);
    let shellHeight = $state(0);
    /**
     * About the most a tooltip takes, a message's three lines included: closer
     * than this to the map's right or bottom edge, it opens the other way.
     */
    const TIP_WIDTH = 300;
    const TIP_HEIGHT = 150;

    interface TipLines {
        /** What kind of thing it was, above it: "Sent", "Watched". */
        kicker: string | null;
        /** The thing itself: a track, a message, a search. */
        title: string;
        /** Its group in the bar, with the group's colour. */
        group: string;
        color: string;
        when: string;
    }

    const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

    const tip = $derived.by<TipLines | null>(() => {
        if (!tooltip || tooltip.mark >= mapped.count) return null;
        const i = tooltip.mark;
        const index = mapped.layer[i];
        const layer = MAPPED_LAYERS[index];
        const placedLayer = placed[layer];
        if (!placedLayer) return null;
        const row = mapped.row[i];
        const group = placedLayer.groups[mapped.group[i]];
        const color = colorOf(index, mapped.group[i]);
        const when = (ms: number | bigint) =>
            new Date(Number(ms)).toLocaleString(undefined, {
                dateStyle: 'medium',
                timeStyle: 'short',
                timeZone: 'UTC',
            });

        if (layer === 'listening' && sources.listening) {
            const rows = sources.listening;
            return {
                kicker: null,
                title: rows.track[row] ?? 'Unknown track',
                group,
                color,
                when: when(rows.ms[row]),
            };
        }
        if (layer === 'messages' && sources.messages) {
            const rows = sources.messages;
            const sender = rows.sender[row];
            const network = NETWORK_LABELS[rows.network[row] as Network];
            const media = rows.mediaKind[row];
            return {
                kicker:
                    mapped.kind[i] === REPLAY_KIND.sent
                        ? 'Sent'
                        : sender && sender !== group
                          ? `From ${sender}`
                          : 'Received',
                title:
                    rows.text[row]?.trim() ||
                    (media ? (MEDIA_LABEL[media] ?? 'Attachment') : 'Message'),
                group: network ? `${group} · ${network}` : group,
                color,
                when: when(rows.ms[row]),
            };
        }
        if (layer === 'activity' && sources.activity) {
            const rows = sources.activity;
            const action = rows.action[row];
            const service = serviceLabel(group);
            const secondary = rows.secondary[row]?.trim();
            return {
                kicker: action && action !== 'other' ? capitalize(action.replace(/-/g, ' ')) : null,
                title: rows.label[row]?.trim() || service,
                group: secondary ? `${service} · ${secondary}` : service,
                color,
                when: when(rows.ms[row]),
            };
        }
        return null;
    });

    function onHover(info: { index: number; x: number; y: number; layer?: { id: string } | null }) {
        if (info.index < 0 || !info.layer) {
            if (tooltip) tooltip = null;
            return;
        }
        const pass = info.layer.id.endsWith('-over') ? styles.over : styles.under;
        tooltip = { x: info.x, y: info.y, mark: pass.indices[info.index] };
    }

    /* ---------------------------------------------------------------- bars */

    interface Segment {
        /** A group's place in its module's groups, or OTHERS. */
        key: number;
        name: string;
        count: number;
        color: string;
    }

    /** Each module's marks in view, its biggest group first, every other group last. */
    const segments = $derived.by(() => {
        const out: Partial<Record<MappedLayer, Segment[]>> = {};
        for (const layer of layers) {
            const tally = tallies[layer]!;
            const groups = placed[layer]!.groups;
            const index = MAPPED_LAYERS.indexOf(layer);
            const list: Segment[] = tally.top.map((t) => ({
                key: t.group,
                name: groupName(layer, groups[t.group]),
                count: t.count,
                color: colorOf(index, t.group),
            }));
            if (tally.others.count > 0) {
                const n = tally.others.groups;
                const noun = n === 1 ? NOUNS[layer].group : NOUNS[layer].groups;
                list.push({
                    key: OTHERS,
                    name: `${n.toLocaleString()} other ${noun}`,
                    count: tally.others.count,
                    color: palette.remainder,
                });
            }
            out[layer] = list;
        }
        return out;
    });

    const barWraps = $state<Record<MappedLayer, HTMLDivElement | null>>({
        listening: null,
        messages: null,
        activity: null,
    });
    let barHover = $state<{ layer: MappedLayer; key: number; x: number } | null>(null);
    const hovered = $derived(
        barHover ? segments[barHover.layer]?.find((s) => s.key === barHover!.key) : undefined
    );

    /** Where a bar's tooltip sits: above the pointer, kept inside the bar. */
    function hoverAt(layer: MappedLayer, key: number, clientX: number) {
        const wrap = barWraps[layer];
        if (!wrap) return;
        const box = wrap.getBoundingClientRect();
        const x = Math.min(Math.max(clientX - box.left, 90), Math.max(90, box.width - 90));
        barHover = { layer, key, x };
    }

    function hoverSegment(layer: MappedLayer, key: number, target: HTMLElement) {
        const box = target.getBoundingClientRect();
        hoverAt(layer, key, box.left + box.width / 2);
    }

    const share = (layer: MappedLayer, n: number) => {
        const total = tallies[layer]?.count ?? 0;
        return total > 0 ? `${Math.round((n / total) * 100).toLocaleString()}%` : '';
    };

    const counted = (layer: MappedLayer, n: number) =>
        `${n.toLocaleString()} ${n === 1 ? NOUNS[layer].one : NOUNS[layer].many}`;

    function pick(layer: MappedLayer, key: number) {
        focus = focus?.layer === layer && focus.group === key ? null : { layer, group: key };
        trackControl(
            VIZ,
            'group',
            focus === null ? 'none' : `${layer}:${key === OTHERS ? 'others' : 'group'}`
        );
    }

    /* ----------------------------------------------------------------- map */

    let container = $state<HTMLDivElement | null>(null);
    let plate = $state<HTMLDivElement | null>(null);
    let map: MaplibreMap | null = null;
    let overlay: MapboxOverlay | null = null;
    let appliedTheme: Theme | null = null;
    let destroyed = false;
    let ready = $state(false);
    let ScatterplotLayerCtor: (new (props: unknown) => unknown) | null = null;
    let IconLayerCtor: (new (props: unknown) => unknown) | null = null;
    let iconAtlas: HTMLCanvasElement | null = null;

    function makeLayers(): unknown[] {
        if (!ScatterplotLayerCtor || !IconLayerCtor || !iconAtlas) return [];
        const withIcons = styles.icons;
        const pass = (name: 'under' | 'over', pickable: boolean) => {
            const style = styles[name];
            const position = positions[name];
            return withIcons
                ? new IconLayerCtor!({
                      id: `mapped-icons-${name}`,
                      data: {
                          length: style.indices.length,
                          attributes: {
                              getPosition: position,
                              getColor: style.colors,
                              // Written from the mapping, as in the replay: given
                              // as `getIcon`, deck.gl would look each one up.
                              instanceIconDefs: style.defs,
                          },
                      },
                      iconAtlas,
                      iconMapping: REPLAY_ICON_MAPPING,
                      getSize: ICON_PX,
                      sizeUnits: 'pixels',
                      billboard: true,
                      pickable,
                      onHover: pickable ? onHover : undefined,
                  })
                : new ScatterplotLayerCtor!({
                      id: `mapped-dots-${name}`,
                      // Non-iterable data: binary attributes live under `data.attributes`.
                      data: {
                          length: style.indices.length,
                          attributes: {
                              getPosition: position,
                              getFillColor: style.colors,
                          },
                      },
                      radiusUnits: 'pixels',
                      getRadius: DOT_PX,
                      pickable,
                      onHover: pickable ? onHover : undefined,
                  });
        };
        // The dimmed marks say nothing worth a tooltip.
        return [pass('under', focus === null), pass('over', true)];
    }

    $effect(() => {
        void styles;
        void positions;
        if (ready) untrack(() => overlay?.setProps({ layers: makeLayers() as never }));
    });

    function readView() {
        if (!map) return;
        const box = map.getBounds();
        view = {
            west: box.getWest(),
            south: box.getSouth(),
            east: box.getEast(),
            north: box.getNorth(),
        };
    }

    /**
     * Whether the reader has moved the map. The marks are rebuilt more than
     * once while an export settles: each rebuild frames them anew only until
     * the reader has taken the view over.
     */
    let moved = false;

    function frame() {
        if (!map || !bounds || moved) return;
        map.fitBounds(bounds, { padding: 24, animate: false });
        readView();
    }

    // New rows: the groups' places change, so a pick no longer names anyone.
    $effect(() => {
        void placed;
        barHover = null;
        untrack(() => {
            focus = null;
            frame();
        });
    });

    // The marks laid out anew: a hovered one is no longer where it was.
    $effect(() => {
        void mapped;
        tooltip = null;
    });

    onMount(() => {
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
            IconLayerCtor = deckLayers.IconLayer as unknown as new (props: unknown) => unknown;
            iconAtlas = drawReplayIconAtlas();

            const theme = themeStore.theme;
            appliedTheme = theme;
            map = new maplibre.Map({
                container,
                style: BASEMAP_URL[theme],
                transformStyle: quietTransform,
                maxZoom: MAPPED_MAX_ZOOM,
                // Kept for the share button, as in the replay: without it the
                // basemap's pixels are gone by the time an export reads them.
                // deck.gl's own canvas keeps its pixels by default.
                canvasContextAttributes: {
                    antialias: true,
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
            // Over the map, not interleaved into it: deck.gl's interleaved mode
            // reads MapLibre internals that MapLibre 6 no longer has.
            overlay = new deckMapbox.MapboxOverlay({
                interleaved: false,
                layers: makeLayers() as never,
            });
            map.addControl(overlay as unknown as IControl);
            for (const type of ['wheel', 'pointerdown', 'keydown'] as const) {
                container.addEventListener(type, () => (moved = true), { passive: true });
            }
            container.addEventListener('pointerleave', () => (tooltip = null));
            map.on('movestart', () => (tooltip = null));
            // Once the map has settled: recolouring while it moves would make
            // the marks flicker as the ranking shifts.
            map.on('moveend', readView);
            map.on('load', frame);
            ready = true;
        })();
    });

    onDestroy(() => {
        destroyed = true;
        map?.remove();
        map = null;
        overlay = null;
    });

    // Follow the app theme: reload the basemap, keeping camera and marks.
    $effect(() => {
        const theme = themeStore.theme;
        if (!ready || !map || theme === appliedTheme) return;
        appliedTheme = theme;
        map.setStyle(BASEMAP_URL[theme], { transformStyle: quietTransform });
    });

    const shareSource = $derived<ShareSource>({
        name: VIZ,
        title,
        element: () => plate,
    });
</script>

{#snippet glyph(layer: MappedLayer)}
    <svg class="glyph" viewBox="0 0 20 20" aria-hidden="true">
        {#if layer === 'listening'}
            <ellipse cx="7.2" cy="15" rx="3.6" ry="2.7" transform="rotate(-22 7.2 15)" />
            <path class="line" d="M10.3 14.2V3q1 3.4 4.6 4.6" />
        {:else if layer === 'messages'}
            <rect x="2" y="3" width="16" height="11" rx="4" />
            <path d="M5 12.5 3.5 18 10 13.5Z" />
        {:else}
            <circle class="line" cx="8.5" cy="8.5" r="5" />
            <path class="line" d="m12.3 12.3 4.7 4.7" />
        {/if}
    </svg>
{/snippet}

<div class="mapped">
    <div class="controls">
        <div class="spacer"></div>
        <ShareMenu source={shareSource} vizId={VIZ} floating={false} />
    </div>

    <div class="plate" bind:this={plate}>
        <div class="map-shell" bind:clientWidth={shellWidth} bind:clientHeight={shellHeight}>
            <div class="map" bind:this={container}></div>
            {#if tooltip && tip}
                {@const flipX = tooltip.x > shellWidth - TIP_WIDTH}
                {@const flipY = tooltip.y > shellHeight - TIP_HEIGHT}
                <div
                    class="chart-tooltip map-tip"
                    style:left={flipX ? undefined : `${tooltip.x + 12}px`}
                    style:right={flipX ? `${shellWidth - tooltip.x + 12}px` : undefined}
                    style:top={flipY ? undefined : `${tooltip.y + 12}px`}
                    style:bottom={flipY ? `${shellHeight - tooltip.y + 12}px` : undefined}
                >
                    {#if tip.kicker}
                        <span class="kicker">{tip.kicker}</span>
                    {/if}
                    <strong class="title">{tip.title}</strong>
                    <span class="by">
                        <span class="swatch" style:background={tip.color}></span>
                        {tip.group}
                    </span>
                    <span>{tip.when}</span>
                </div>
            {/if}
        </div>

        <div class="bars">
            {#each layers as layer (layer)}
                {@const tally = tallies[layer]}
                {@const list = segments[layer] ?? []}
                <div class="row" class:off={!shown[layer]} data-module={layer}>
                    <button
                        type="button"
                        class="toggle"
                        aria-pressed={shown[layer]}
                        aria-label="{shown[layer] ? 'Hide' : 'Show'} {moduleById(layer).label}"
                        onclick={() => toggle(layer)}
                    >
                        {@render glyph(layer)}
                        {moduleById(layer).label}
                    </button>
                    <div class="bar-wrap" bind:this={barWraps[layer]}>
                        {#if list.length}
                            <div
                                class="bar"
                                role="group"
                                aria-label="{moduleById(layer).label}: {NOUNS[layer]
                                    .groups} in view"
                            >
                                {#each list as segment (segment.key)}
                                    <button
                                        type="button"
                                        class="segment"
                                        class:faded={focus !== null &&
                                            (focus.layer !== layer || focus.group !== segment.key)}
                                        disabled={!shown[layer]}
                                        style:flex-grow={segment.count}
                                        style:background={segment.color}
                                        aria-label="{segment.name}, {counted(layer, segment.count)}"
                                        aria-pressed={focus?.layer === layer &&
                                            focus.group === segment.key}
                                        onpointerenter={(e) =>
                                            hoverAt(layer, segment.key, e.clientX)}
                                        onpointermove={(e) =>
                                            hoverAt(layer, segment.key, e.clientX)}
                                        onpointerleave={() => (barHover = null)}
                                        onfocus={(e) =>
                                            hoverSegment(layer, segment.key, e.currentTarget)}
                                        onblur={() => (barHover = null)}
                                        onclick={() => pick(layer, segment.key)}
                                    ></button>
                                {/each}
                            </div>
                        {:else}
                            <div class="bar empty"></div>
                        {/if}
                        {#if barHover?.layer === layer && hovered}
                            <div class="chart-tooltip bar-tip" style:left="{barHover.x}px">
                                <strong>{hovered.name}</strong>
                                <span>
                                    {counted(layer, hovered.count)} · {share(layer, hovered.count)}
                                </span>
                            </div>
                        {/if}
                    </div>
                    <p class="tally">
                        {counted(layer, tally?.count ?? 0)} · {(
                            tally?.groups ?? 0
                        ).toLocaleString()}
                        {tally?.groups === 1 ? NOUNS[layer].group : NOUNS[layer].groups}
                    </p>
                </div>
            {/each}
        </div>
    </div>
</div>

<style>
    .mapped {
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

    .spacer {
        flex: 1;
    }

    .plate {
        display: flex;
        flex-direction: column;
        gap: 0.9rem;
        background: hsl(var(--background));
    }

    .map-shell {
        position: relative;
        height: clamp(420px, 68vh, 760px);
        border-radius: var(--radius-md);
        overflow: hidden;
        border: 1px solid hsl(var(--border));
    }

    .map {
        width: 100%;
        height: 100%;
    }

    .map-tip {
        max-width: 18rem;
    }

    .map-tip .kicker {
        font-size: var(--text-small);
        text-transform: uppercase;
        letter-spacing: 0.04em;
    }

    /* A message can run long: three lines of it, then an ellipsis. */
    .map-tip .title {
        display: -webkit-box;
        -webkit-box-orient: vertical;
        -webkit-line-clamp: 3;
        line-clamp: 3;
        overflow: hidden;
    }

    .by {
        display: inline-flex;
        align-items: center;
        gap: 0.35rem;
    }

    .swatch {
        width: 0.6rem;
        height: 0.6rem;
        border-radius: 50%;
        flex: none;
    }

    /* One row per module: its switch, its bar, its count, the bars lined up. */
    .bars {
        display: grid;
        grid-template-columns: max-content minmax(0, 1fr) max-content;
        align-items: center;
        gap: 0.55rem 0.9rem;
    }

    .row {
        display: contents;
    }

    .toggle {
        display: inline-flex;
        align-items: center;
        gap: 0.4rem;
        justify-self: start;
        border: 1px solid hsl(var(--border));
        background: hsl(var(--secondary) / 0.45);
        color: hsl(var(--foreground));
        border-radius: var(--radius-pill);
        padding: 0.25rem 0.75rem 0.25rem 0.55rem;
        font: inherit;
        font-size: var(--text-small);
        cursor: pointer;
    }

    .toggle[aria-pressed='true'] {
        border-color: var(--module-accent);
    }

    .toggle[aria-pressed='false'] {
        color: hsl(var(--muted-foreground));
        background: transparent;
    }

    .toggle:focus-visible {
        outline: 2px solid hsl(var(--ring));
        outline-offset: 2px;
    }

    .glyph {
        width: 1rem;
        height: 1rem;
        flex: none;
        fill: var(--module-peak);
    }

    .glyph .line {
        fill: none;
        stroke: var(--module-peak);
        stroke-width: 2.2;
        stroke-linecap: round;
    }

    .toggle[aria-pressed='false'] .glyph {
        opacity: 0.35;
    }

    .bar-wrap {
        position: relative;
        min-width: 0;
    }

    /* One stretch per group, as wide as its share of the view: hairline gaps
       in the page colour keep neighbours apart. */
    .bar {
        display: flex;
        gap: 1px;
        height: 14px;
        border-radius: var(--radius-pill);
        overflow: hidden;
        transition: opacity 120ms ease;
    }

    .bar.empty {
        background: hsl(var(--muted));
    }

    .row.off .bar {
        opacity: 0.2;
    }

    .segment {
        flex: 1 1 0;
        min-width: 0;
        height: 100%;
        margin: 0;
        padding: 0;
        border: none;
        cursor: pointer;
        transition: opacity 120ms ease;
    }

    .segment:disabled {
        cursor: default;
    }

    .segment.faded {
        opacity: 0.25;
    }

    .segment:focus-visible {
        outline: 2px solid hsl(var(--ring));
        outline-offset: -2px;
    }

    .bar-tip {
        bottom: calc(100% + 6px);
        transform: translateX(-50%);
        white-space: nowrap;
    }

    .tally {
        margin: 0;
        font-size: var(--text-small);
        color: hsl(var(--muted-foreground));
        font-variant-numeric: tabular-nums;
        white-space: nowrap;
    }

    .row.off .tally {
        opacity: 0.6;
    }

    /* On a phone: the switch and the count on one line, the bar under them. */
    @media (max-width: 639px) {
        .bars {
            display: flex;
            flex-direction: column;
            align-items: stretch;
            gap: 0.8rem;
        }

        .row {
            display: grid;
            grid-template-columns: minmax(0, 1fr) auto;
            grid-template-areas: 'toggle tally' 'bar bar';
            align-items: center;
            gap: 0.4rem 0.6rem;
        }

        .toggle {
            grid-area: toggle;
        }

        .tally {
            grid-area: tally;
        }

        .bar-wrap {
            grid-area: bar;
        }
    }

    @media (prefers-reduced-motion: reduce) {
        .bar,
        .segment {
            transition: none;
        }
    }
</style>
