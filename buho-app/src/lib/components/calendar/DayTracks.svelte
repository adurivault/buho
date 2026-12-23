<script lang="ts">
    import Icon from '#lib/components/Icon.svelte';
    import { moduleById, type ModuleId } from '#lib/data/modules.ts';
    import { serviceLabel } from '#lib/data/queries/activityQueries.ts';
    import type { Coverage } from '#lib/calendar/days.ts';
    import {
        CALENDAR_ORDER,
        dayTrackText,
        emptyTrackText,
        type FigureContext,
    } from '#lib/calendar/figures.ts';
    import { clock, formatShortDay } from '#lib/utils/dates.ts';
    import { plural } from '#lib/utils/format.ts';
    import {
        DAY_MINUTES,
        SPEED_BIN_MINUTES,
        type DayTimeline,
        type SpeedBin,
    } from '#lib/calendar/timeline.ts';
    import {
        conversationRows,
        photoRows,
        serviceRows,
        type Tick,
        type TickRow,
    } from '#lib/calendar/tracks.ts';
    import { receivedColor, sentColor } from '#lib/utils/dimensionColors.ts';
    import { peakColor } from '#lib/visualizations/themeColors.ts';
    import { colorAt } from '#lib/visualizations/healthRamp.ts';
    import { sleepStops } from '#lib/visualizations/sleepColors.ts';
    import { SLEEP_STAGES, type SleepStage } from '#lib/types/sleep.ts';
    import { themeStore } from '#lib/stores/themeStore.svelte.ts';
    import { formatHoursMinutes } from '#lib/utils/duration.ts';
    import ChartTip from './ChartTip.svelte';
    import PhotoThumb from '#lib/components/photos/PhotoThumb.svelte';

    /**
     * The open day on one clock, a track per module: places and trips,
     * listening, messages by contact, Google activity by service, steps and
     * heart rate per quarter-hour, and the sleep, deeper the taller. Each module's figure for the day sits under
     * its name; what the track counts is in the name's tooltip, as on the
     * year's lanes. Messages and Google activity give a row per contact or
     * service, under a line carrying the module's name and total.
     *
     * Every mark carries its tooltip in `data-tip`, read by one pointer handler
     * on the whole body: a day can hold several hundred marks, and one listener
     * serves them all.
     */
    interface Props {
        day: DayTimeline;
        loaded: Record<ModuleId, boolean>;
        coverage: Partial<Record<ModuleId, Coverage>>;
        context: FigureContext;
        onAdd: (module: ModuleId) => void;
        /** The minute of the day under the pointer, null when it leaves the tracks. */
        onCursor: (minute: number | null) => void;
    }

    let { day, loaded, coverage, context, onAdd, onCursor }: Props = $props();

    const GUTTER = 160;
    const HOURS = [0, 3, 6, 9, 12, 15, 18, 21];

    /**
     * The speed at the top of the positions track. Square-root scale, so a walk
     * still shows beside a drive; a train or a plane runs off the top, and its
     * tooltip gives the real figure.
     */
    const SPEED_TOP_KMH = 130;
    const SPEED_HEIGHT = 30;

    /** A chart over the whole day, for a module that has one row. */
    type Chart = 'speed' | 'plays' | 'viewings' | 'steps' | 'heart';

    type Track = {
        module: ModuleId;
        key: string;
        /** Space above it. */
        gap: number;
        height: number;
        /** What a mark stands for, in the name's tooltip. */
        unit?: string;
    } & (
        | { kind: Chart | 'sleep' | 'missing' | 'heading' }
        /** `small`: in a contact or service row, under the module's heading. */
        | { kind: 'none'; note: string; small?: boolean }
        | { kind: 'ticks'; row: TickRow }
    );

    /**
     * How each module lays its day out: one chart, or a heading with a row per
     * conversation, service or kind of picture under it.
     */
    type Layout = { gap: number; unit: () => string } & (
        { chart: Chart; height: number; held: () => boolean } | { rows: () => TickRow[] }
    );
    const LAYOUTS: Record<ModuleId, Layout> = {
        positions: {
            gap: 0,
            chart: 'speed',
            height: SPEED_HEIGHT,
            held: () => !!day.positions?.points.length,
            unit: () =>
                `Speed every ${SPEED_BIN_MINUTES} minutes, square-root scale up to ${SPEED_TOP_KMH} km/h`,
        },
        listening: {
            gap: 12,
            chart: 'plays',
            height: 26,
            held: () => plays.length > 0,
            unit: () =>
                `Each play · ${plays.length.toLocaleString()} ${plural(plays.length, 'play')}`,
        },
        watching: {
            gap: 12,
            chart: 'viewings',
            height: 26,
            held: () => viewings.length > 0,
            unit: () => 'Each episode or film, as long as you watched it',
        },
        messages: {
            gap: 14,
            rows: () => conversationRows(day.messages ?? []),
            unit: () =>
                'Each message, a row per conversation: sent in one colour, received in the other',
        },
        activity: {
            gap: 14,
            rows: () => serviceRows(day.activity ?? [], serviceLabel),
            unit: () => 'Each entry, a row per service',
        },
        steps: {
            gap: 14,
            chart: 'steps',
            height: 42,
            held: () => steps.some((value) => value !== null),
            unit: () => 'Steps per 15 minutes',
        },
        health: {
            gap: 12,
            chart: 'heart',
            height: 26,
            held: () => heartValues.length > 0,
            unit: () =>
                `Mean heart rate per 15 minutes · ${Math.round(Math.min(...heartValues))}–${Math.round(Math.max(...heartValues))} bpm`,
        },
        photos: {
            gap: 14,
            rows: () => photoRows(day.photos ?? []),
            unit: () => 'Each photo or video, a row per kind',
        },
    };
    const ROW_HEIGHT = 13;

    let width = $state(0);

    let body = $state<HTMLDivElement | null>(null);
    let tip = $state<{ x: number; y: number; text: string; photos: string[] } | null>(null);

    /** The minute under the pointer, drawn as a line across the tracks. */
    let cursor = $state<number | null>(null);

    function onMove(event: PointerEvent) {
        if (!body) return;
        const rect = body.getBoundingClientRect();
        const x = event.clientX - rect.left;
        const lanes = rect.width - GUTTER;
        const minute =
            x >= GUTTER && lanes > 0
                ? Math.min(DAY_MINUTES - 1, Math.floor(((x - GUTTER) / lanes) * DAY_MINUTES))
                : null;
        if (minute !== cursor) {
            cursor = minute;
            onCursor(minute);
        }

        const mark = event.target instanceof Element ? event.target.closest('[data-tip]') : null;
        const text = mark?.getAttribute('data-tip');
        const photos = mark?.getAttribute('data-photos')?.split(' ').filter(Boolean) ?? [];
        tip = text ? { x, y: event.clientY - rect.top, text, photos } : null;
    }

    function onLeave() {
        tip = null;
        cursor = null;
        onCursor(null);
    }

    /** Whether the module's export reaches the open day. */
    function covers(module: ModuleId): boolean {
        const span = coverage[module];
        return span !== undefined && day.date >= span.first && day.date <= span.last;
    }

    /** The day's figure under a track's name, or what stands in for it on an empty day. */
    function figureOf(module: ModuleId): string {
        return (
            dayTrackText(module, day, context) ??
            emptyTrackText(module, covers(module), context.measure)
        );
    }

    function noteFor(module: ModuleId): string {
        const span = coverage[module];
        if (span && day.date < span.first) return `Export starts ${formatShortDay(span.first)}`;
        if (span && day.date > span.last) return `Export ends ${formatShortDay(span.last)}`;
        return 'No record';
    }

    /** The nights' track, last: only once a night was ever recorded, then on every day. */
    const sleepTrack = $derived.by((): Track[] => {
        if (!day.sleep) return [];
        const track = { module: 'health' as const, key: 'sleep', gap: 12, height: 26 };
        return day.sleep.stretches.length > 0
            ? [
                  {
                      ...track,
                      kind: 'sleep',
                      unit: 'Each stage, deeper sleep taller; the figure is the night that ended this day',
                  },
              ]
            : [{ ...track, kind: 'none', note: 'No night recorded' }];
    });

    const moduleTracks = $derived(
        CALENDAR_ORDER.flatMap((module, index): Track[] => {
            const layout = LAYOUTS[module];
            const track = { module, key: module, gap: index === 0 ? 0 : layout.gap };
            if (!loaded[module]) return [{ ...track, kind: 'missing', height: 16 }];

            if ('chart' in layout) {
                const { chart, height } = layout;
                // As tall empty as drawn, so nothing below it moves.
                return layout.held()
                    ? [{ ...track, kind: chart, height, unit: layout.unit() }]
                    : [{ ...track, kind: 'none', height, note: noteFor(module) }];
            }
            // The heading is there on every day, so the name never moves; only
            // the rows under it come and go.
            const unit = layout.unit();
            const heading: Track = { ...track, kind: 'heading', height: 18, unit };
            const below = { module, gap: 3, height: ROW_HEIGHT };
            const rows = layout.rows().map(
                // By position: two services can read as the same name.
                (row, i): Track => ({ ...below, key: `${module}-${i}`, kind: 'ticks', row, unit })
            );
            if (rows.length > 0) return [heading, ...rows];
            const note = noteFor(module);
            return [heading, { ...below, key: `${module}-none`, kind: 'none', note, small: true }];
        })
    );

    const tracks = $derived([...moduleTracks, ...sleepTrack]);

    /** How tall each stage stands, as a share of the track. */
    const STAGE_DEPTH: Record<SleepStage, number> = {
        deep: 1,
        light: 0.7,
        rem: 0.45,
        asleep: 0.7,
        awake: 0.15,
        in_bed: 0.25,
    };
    const stageColor = $derived.by(() => {
        void themeStore.theme;
        const stops = sleepStops();
        return (stage: SleepStage) => stops[SLEEP_STAGES.findIndex(({ id }) => id === stage)].color;
    });
    const sleepFigure = $derived(
        day.sleep?.slept ? `${formatHoursMinutes(day.sleep.slept * 60)} asleep` : '—'
    );
    const stageLabel = (stage: SleepStage) =>
        SLEEP_STAGES.find(({ id }) => id === stage)?.label ?? stage;

    const plays = $derived(day.listening?.plays ?? []);
    const viewings = $derived(day.watching ?? []);
    const steps = $derived(day.steps ?? []);
    const stepPeak = $derived(Math.max(1, ...steps.map((v) => v ?? 0)));
    const heart = $derived(day.heartRate?.quarters ?? []);
    const heartValues = $derived(heart.filter((v): v is number => v !== null));

    const heartColor = $derived.by(() => {
        const stops = day.heartRate?.stops ?? [];
        return stops.length < 2 ? () => peakColor('health') : colorAt(stops);
    });

    const share = (minute: number) =>
        (Math.max(0, Math.min(DAY_MINUTES, minute)) / DAY_MINUTES) * 100;

    const bins = $derived(day.positions?.bins ?? []);

    function speedHeight(kmh: number): number {
        return Math.sqrt(Math.min(kmh, SPEED_TOP_KMH) / SPEED_TOP_KMH) * (SPEED_HEIGHT - 2);
    }

    /** The curve as a stepped area, one flat top per bin, broken where nothing was recorded. */
    const speedPath = $derived.by(() => {
        let path = '';
        let open = false;
        bins.forEach((bin, i) => {
            if (!bin) {
                if (open) path += `L${i},${SPEED_HEIGHT}Z`;
                open = false;
                return;
            }
            const top = SPEED_HEIGHT - speedHeight(bin.kmh);
            path += open
                ? `L${i},${top}L${i + 1},${top}`
                : `M${i},${SPEED_HEIGHT}L${i},${top}L${i + 1},${top}`;
            open = true;
        });
        if (open) path += `L${bins.length},${SPEED_HEIGHT}Z`;
        return path;
    });

    function speedTip(i: number, bin: SpeedBin): string {
        const from = i * SPEED_BIN_MINUTES;
        const when = `${clock(from)}–${clock(from + SPEED_BIN_MINUTES)}`;
        if (bin.km <= 0) return `${when} · still`;
        const kmh = Math.round(bin.kmh).toLocaleString();
        const km = (Math.round(bin.km * 10) / 10).toLocaleString();
        return `${when} · ${kmh} km/h · ${km} km`;
    }

    /**
     * A message tick in the colours of who wrote: yours above, theirs below
     * when a minute held both. Activity ticks keep the module's colour.
     */
    function tickFill(tick: Tick): string | undefined {
        if (tick.sent === undefined) return undefined;
        const received = tick.count - tick.sent;
        if (received === 0) return sentColor();
        if (tick.sent === 0) return receivedColor();
        return `linear-gradient(${sentColor()} 0 50%, ${receivedColor()} 50% 100%)`;
    }

    function quarterTip(q: number, text: string): string {
        return `${clock(q * 15)}–${clock(q * 15 + 15)} · ${text}`;
    }
</script>

<div class="tracks" bind:clientWidth={width}>
    <div class="hours">
        {#each HOURS as hour (hour)}
            <span class="hour" style:left="calc({GUTTER}px + (100% - {GUTTER}px) * {hour / 24})">
                {clock(hour * 60)}
            </span>
        {/each}
    </div>

    <div
        class="body"
        role="group"
        aria-label="The day's tracks"
        bind:this={body}
        onpointermove={onMove}
        onpointerleave={onLeave}
    >
        {#each HOURS as hour (hour)}
            <div
                class="hour-line"
                style:left="calc({GUTTER}px + (100% - {GUTTER}px) * {hour / 24})"
            ></div>
        {/each}

        {#each tracks as track (track.key)}
            {@const module = moduleById(track.module)}
            <div
                class="track"
                class:missing={track.kind === 'missing'}
                style:margin-top="{track.gap}px"
                data-module={module.id}
            >
                <div class="gutter" style:height="{track.height}px" title={track.unit}>
                    {#if track.kind === 'ticks'}
                        <span class="indent"></span>
                        <span class="row-name">{track.row.label}</span>
                        <span class="row-count">{track.row.count.toLocaleString()}</span>
                    {:else if track.kind === 'heading'}
                        <Icon name={module.icon} size={18} />
                        <span class="name">{module.label}</span>
                        <span class="figure">{figureOf(track.module)}</span>
                    {:else if track.kind === 'none' && track.small}
                        <span class="indent"></span>
                    {:else}
                        {@const nights = track.key === 'sleep'}
                        {@const figure =
                            track.kind === 'missing'
                                ? null
                                : nights
                                  ? sleepFigure
                                  : figureOf(track.module)}
                        <Icon name={nights ? 'bed' : module.icon} size={18} />
                        <span class="label">
                            <span class="name">{nights ? 'Sleep' : module.label}</span>
                            {#if figure}
                                <span class="figure">{figure}</span>
                            {/if}
                        </span>
                    {/if}
                </div>

                <div
                    class="lane"
                    class:bare={track.kind === 'heading'}
                    style:height="{track.height}px"
                >
                    {#if track.kind === 'heading'}
                        {#if track.module === 'messages'}
                            <span class="legend">
                                <i style:background={sentColor()}></i>Sent
                                <i style:background={receivedColor()}></i>Received
                            </span>
                        {/if}
                    {:else if track.kind === 'missing'}
                        <div class="hatch">
                            Not imported
                            <button type="button" class="add" onclick={() => onAdd(track.module)}>
                                Add
                            </button>
                        </div>
                    {:else if track.kind === 'none'}
                        <div class="hatch">{track.note}</div>
                    {:else if track.kind === 'speed'}
                        <svg
                            class="speed"
                            viewBox="0 0 {bins.length} {SPEED_HEIGHT}"
                            preserveAspectRatio="none"
                            aria-hidden="true"
                        >
                            <path d={speedPath} />
                        </svg>
                        {#each bins as bin, i (i)}
                            {#if bin}
                                <div
                                    class="speed-hit"
                                    style:left="{(i / bins.length) * 100}%"
                                    style:width="{100 / bins.length}%"
                                    data-tip={speedTip(i, bin)}
                                ></div>
                            {/if}
                        {/each}
                    {:else if track.kind === 'plays'}
                        {#each plays as play, i (i)}
                            <div
                                class="play"
                                style:left="{share(play.start)}%"
                                style:width="max(1px, {share(play.start + (play.minutes ?? 0)) -
                                    share(play.start)}%)"
                                data-tip="{clock(play.start)} · {play.track ??
                                    'Unknown track'}{play.artist ? ` — ${play.artist}` : ''}"
                            ></div>
                        {/each}
                    {:else if track.kind === 'viewings'}
                        {#each viewings as { start, minutes, show, episode }, i (i)}
                            <div
                                class="play"
                                style:left="{share(start)}%"
                                style:width="max(1px, {share(start + minutes) - share(start)}%)"
                                data-tip="{clock(start)} · {show}{episode ? `\n${episode}` : ''}"
                            ></div>
                        {/each}
                    {:else if track.kind === 'ticks'}
                        {#each track.row.ticks as tick (tick.minute)}
                            <div
                                class="tick"
                                style:left="{share(tick.minute)}%"
                                style:background={tickFill(tick)}
                                data-tip={tick.tip}
                                data-photos={tick.photos?.join(' ')}
                            ></div>
                        {/each}
                    {:else if track.kind === 'steps'}
                        <div class="quarters">
                            {#each steps as value, q (q)}
                                <div
                                    class="step"
                                    style:height="{value
                                        ? Math.max(1, (value / stepPeak) * 40)
                                        : 0}px"
                                    data-tip={quarterTip(
                                        q,
                                        value ? `${value.toLocaleString()} steps` : 'no steps'
                                    )}
                                ></div>
                            {/each}
                        </div>
                    {:else if track.kind === 'sleep'}
                        {#each day.sleep?.stretches ?? [] as stretch, i (i)}
                            <div
                                class="stage"
                                style:left="{share(stretch.start)}%"
                                style:width="{share(stretch.end) - share(stretch.start)}%"
                                style:height="{STAGE_DEPTH[stretch.stage] * 100}%"
                                style:background={stageColor(stretch.stage)}
                                data-tip="{clock(stretch.start)}–{clock(stretch.end)} · {stageLabel(
                                    stretch.stage
                                )}"
                            ></div>
                        {/each}
                    {:else if track.kind === 'heart'}
                        <div class="quarters band">
                            {#each heart as value, q (q)}
                                <div
                                    class="beat"
                                    style:background={value === null
                                        ? 'transparent'
                                        : heartColor(value)}
                                    data-tip={quarterTip(
                                        q,
                                        value === null ? 'no reading' : `${Math.round(value)} bpm`
                                    )}
                                ></div>
                            {/each}
                        </div>
                    {/if}
                </div>
            </div>
        {/each}

        {#if cursor !== null}
            <div
                class="cursor"
                style:left="calc({GUTTER}px + (100% - {GUTTER}px) * {cursor / DAY_MINUTES})"
            ></div>
        {/if}

        {#if tip?.photos.length}
            {@const photos = tip.photos}
            <!-- A photo's tick previews the pictures of its minute. -->
            <ChartTip x={tip.x} y={tip.y} {width} text={tip.text}>
                {#snippet media()}
                    <div class="previews">
                        {#each photos as uuid (uuid)}
                            <span class="preview"><PhotoThumb {uuid} fit="contain" /></span>
                        {/each}
                    </div>
                {/snippet}
            </ChartTip>
        {:else if tip}
            <ChartTip x={tip.x} y={tip.y} {width} text={tip.text} />
        {/if}
    </div>
</div>

<style>
    .tracks {
        display: flex;
        flex-direction: column;
        margin-top: 8px;
    }

    .hours {
        position: relative;
        height: 22px;
    }

    .hour {
        position: absolute;
        bottom: 4px;
        padding-left: 4px;
        font-family: var(--font-mono);
        font-size: 0.7rem;
        color: hsl(var(--muted-foreground));
        white-space: nowrap;
    }

    .body {
        position: relative;
        display: flex;
        flex-direction: column;
    }

    .cursor {
        position: absolute;
        top: 0;
        bottom: 0;
        width: 1px;
        background: color-mix(in srgb, hsl(var(--foreground)) 45%, transparent);
        pointer-events: none;
    }

    .hour-line {
        position: absolute;
        top: 0;
        bottom: 0;
        width: 1px;
        background: hsl(var(--border));
    }

    .track {
        position: relative;
        display: flex;
        align-items: center;
    }

    .gutter {
        flex: 0 0 160px;
        box-sizing: border-box;
        display: flex;
        align-items: center;
        gap: 8px;
        min-width: 0;
        padding-right: 12px;
        color: hsl(var(--foreground));
    }

    .gutter :global(svg) {
        flex: none;
        color: var(--module-accent);
    }

    .missing .gutter {
        opacity: 0.5;
    }

    .label {
        display: flex;
        flex-direction: column;
        gap: 1px;
        min-width: 0;
    }

    .name {
        font-size: var(--text-body);
        font-weight: 600;
        line-height: 1.2;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
    }

    .figure {
        font-size: var(--text-small);
        font-weight: 600;
        line-height: 1.2;
        font-variant-numeric: tabular-nums;
        white-space: nowrap;
        color: var(--module-accent);
    }

    .indent {
        flex: 0 0 18px;
    }

    .row-name {
        flex: 1 1 auto;
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        font-size: var(--text-label);
        line-height: 1;
        white-space: nowrap;
    }

    .row-count {
        font-family: var(--font-mono);
        font-size: 0.68rem;
        line-height: 1;
        font-variant-numeric: tabular-nums;
        color: hsl(var(--muted-foreground));
    }

    .lane {
        position: relative;
        flex: 1 1 auto;
        min-width: 0;
        overflow: hidden;
        background: color-mix(in srgb, hsl(var(--secondary)) 45%, transparent);
    }

    /* The line naming messages or activity carries no marks of its own. */
    .lane.bare {
        background: transparent;
    }

    .legend {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        height: 100%;
        font-size: var(--text-label);
        color: hsl(var(--muted-foreground));
    }

    .legend i {
        width: 8px;
        height: 8px;
        border-radius: 2px;
    }

    .legend i:not(:first-child) {
        margin-left: 8px;
    }

    .hatch {
        position: absolute;
        inset: 0;
        display: flex;
        align-items: center;
        gap: 10px;
        padding: 0 12px;
        font-size: var(--text-label);
        line-height: 1;
        white-space: nowrap;
        color: hsl(var(--muted-foreground));
        background: repeating-linear-gradient(
            135deg,
            hsl(var(--border)) 0 1px,
            transparent 1px 6px
        );
    }

    .add {
        border: 0;
        padding: 0;
        font: inherit;
        color: hsl(var(--muted-foreground));
        text-decoration: underline;
        text-underline-offset: 2px;
        background: transparent;
        cursor: pointer;
    }

    .add:hover {
        color: hsl(var(--foreground));
    }

    .speed {
        position: absolute;
        inset: 0;
        width: 100%;
        height: 100%;
    }

    .speed path {
        fill: var(--module-fill);
    }

    .speed-hit {
        position: absolute;
        top: 0;
        bottom: 0;
    }

    .play {
        position: absolute;
        top: 3px;
        height: 20px;
        border-radius: 1px;
        background: var(--module-fill);
    }

    .stage {
        position: absolute;
        bottom: 0;
    }

    .tick {
        position: absolute;
        top: 1px;
        width: 2px;
        height: 11px;
        border-radius: 1px;
        background: var(--module-peak);
    }

    .quarters {
        display: flex;
        align-items: flex-end;
        gap: 1px;
        height: 100%;
    }

    .quarters.band {
        align-items: stretch;
        gap: 0;
    }

    .step {
        flex: 1 1 0;
        min-width: 0;
        background: var(--module-fill);
    }

    .beat {
        flex: 1 1 0;
        min-width: 0;
    }

    .previews {
        display: flex;
        gap: 4px;
    }

    .preview {
        width: 7.5rem;
        aspect-ratio: 4 / 3;
        border-radius: 3px;
        overflow: hidden;
    }
</style>
