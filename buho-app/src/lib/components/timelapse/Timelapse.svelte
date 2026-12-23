<script lang="ts">
    /**
     * The timelapse: the whole history played day after day on a dashboard
     * where every tile runs on the same clock. Counters tick over what has
     * added up since the first day; the charts show the days just before the
     * one played, as many as the reader picks. Under them every module's curve
     * over the whole history, which is also the way through it.
     */
    import { onDestroy, onMount, tick, untrack } from 'svelte';
    import { resolve } from '$app/paths';
    import Icon from '#lib/components/Icon.svelte';
    import ShareMenu from '#lib/components/ShareMenu.svelte';
    import ChipGroup from '#lib/components/visualizations/ChipGroup.svelte';
    import Scrubber from '#lib/components/visualizations/Scrubber.svelte';
    import { trackControl } from '#lib/analytics.ts';
    import { CALENDAR_ORDER } from '#lib/calendar/figures.ts';
    import {
        buildTimelapse,
        dayAt,
        DEFAULT_SPEED,
        DEFAULT_WINDOW,
        figureAt,
        figureBetween,
        INDICATOR_NOTES,
        INDICATORS,
        indicatorName,
        indicatorText,
        outsideNote,
        speedLabel,
        TIMELAPSE_SPEEDS,
        TIMELAPSE_WINDOWS,
        windowLabel,
        windowStart,
        yearTicks,
        type IndicatorId,
        type TimelapseRows,
        type TimelapseSpeed,
        type TimelapseWindow,
    } from '#lib/calendar/timelapse.ts';
    import { SINCE_START } from '#lib/calendar/tally.ts';
    import { ACTIVITY_OTHER } from '#lib/data/queries/positionsQueries.ts';
    import { moduleById, type ModuleId } from '#lib/data/modules.ts';
    import type { Measure } from '#lib/data/sql/measure.ts';
    import { clipDurationMs, type ShareSource } from '#lib/export/index.ts';
    import { calendarStore } from '#lib/stores/calendarStore.svelte.ts';
    import {
        DAY_MS,
        dayMs,
        daysBetween,
        formatDay,
        formatMonth,
        formatShortDay,
    } from '#lib/utils/dates.ts';
    import type { Frame, Path } from '#lib/visualizations/timelapseBoard.ts';
    import ArtistRace from './ArtistRace.svelte';
    import BoardMap from './BoardMap.svelte';
    import BoardPanel from './BoardPanel.svelte';
    import BoardSelect from './BoardSelect.svelte';
    import CityArcs from './CityArcs.svelte';
    import ConversationOrbit from './ConversationOrbit.svelte';
    import DaySpiral from './DaySpiral.svelte';
    import FigurePair from './FigurePair.svelte';
    import HeartBeat from './HeartBeat.svelte';
    import HourDial from './HourDial.svelte';
    import NightRows from './NightRows.svelte';
    import SearchWords from './SearchWords.svelte';
    import TimelapseLane from './TimelapseLane.svelte';
    import TravelSplit from './TravelSplit.svelte';

    interface Props {
        rows: TimelapseRows;
        /** Everywhere the reader has been; null without positions, or until they are read. */
        path: Path | null;
        /** What listening counts — `listeningMeasure.measure`. */
        measure: Measure;
        /** Whether more data is on its way: the clock waits for it. */
        waiting?: boolean;
    }

    let { rows, path, measure, waiting = false }: Props = $props();

    const VIZ = 'timelapse';
    const reducedMotion =
        typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

    let counted = $state<TimelapseWindow>(DEFAULT_WINDOW);
    let speed = $state<TimelapseSpeed>(DEFAULT_SPEED);
    let playing = $state(false);
    /** What the charts draw: the playhead, in days since the first one, and the time since the last. */
    let frame = $state.raw<Frame>({ index: 0, dt: Infinity });
    const at = $derived(frame.index);
    /** The indicator each lane draws, where the reader picked another than its first. */
    let picked = $state<Partial<Record<ModuleId, IndicatorId>>>({});

    let stage = $state<HTMLElement | null>(null);
    let laneWidth = $state(0);
    let visible = $state(true);

    const data = $derived(buildTimelapse(rows, counted));
    const totals = $derived(buildTimelapse(rows, SINCE_START));
    const firstMs = $derived(data ? dayMs(data.first) : 0);
    /** What every chart counts over. */
    const span = $derived({ firstMs, count: data?.count ?? 0, window: counted });
    const last = $derived(data ? data.count - 1 : 0);
    const index = $derived(Math.min(Math.floor(at), last));
    const day = $derived(data ? dayAt(data, index) : null);
    const ended = $derived(at >= last);

    const lanes = $derived(
        CALENDAR_ORDER.flatMap((id) => {
            const series = data?.series.filter((s) => s.module === id) ?? [];
            if (series.length === 0) return [];
            const drawn = series.find((s) => s.id === picked[id]) ?? series[0];
            return [{ module: moduleById(id), series, drawn }];
        })
    );
    const years = $derived(data ? yearTicks(data) : []);
    /** Narrowest a year gets on the axis before every other one goes unnamed. */
    const YEAR_MIN_PX = 44;
    const yearStep = $derived(
        data && laneWidth > 0
            ? Math.max(1, Math.ceil((YEAR_MIN_PX * data.count) / 365.25 / laneWidth))
            : 1
    );

    // Whether the reader has touched the controls: until then, exports still
    // coming in start the film over rather than join it halfway.
    let touched = false;
    let showing = '';
    let origin = '';
    $effect(() => {
        const next = data;
        if (!next) return;
        const cast = `${next.first}|${next.count}|${Object.keys(next.coverage).join()}`;
        if (cast === showing) return;
        showing = cast;
        untrack(() => {
            if (touched) {
                // The same day, wherever the history now starts.
                const moved = (dayMs(origin) - dayMs(next.first)) / DAY_MS;
                moveTo(Math.max(0, Math.min(at + moved, next.count - 1)), Infinity);
            } else {
                // Without motion, the whole picture: the last day, all of it filled in.
                moveTo(reducedMotion ? next.count - 1 : 0, Infinity);
                playing = !reducedMotion;
            }
            origin = next.first;
        });
    });

    function moveTo(index: number, dt: number) {
        frame = { index, dt: reducedMotion ? Infinity : dt };
    }

    /** How long the charts go on moving once the playhead has stopped, to come to rest. */
    const SETTLE_MS = 1600;
    /** Milliseconds left of it. */
    let settling = $state(0);
    const settle = () => (settling = reducedMotion ? 0 : SETTLE_MS);

    let rafId = 0;
    let lastTs = 0;
    function step(ts: number) {
        const dt = lastTs ? Math.min(ts - lastTs, 100) : 0;
        lastTs = ts;
        if (playing) {
            const index = Math.min(at + (dt / 1000) * speed, last);
            moveTo(index, dt);
            if (index >= last) {
                playing = false;
                settle();
            }
        } else {
            settling = Math.max(0, settling - dt);
            moveTo(at, dt);
        }
        rafId = playing || settling > 0 ? requestAnimationFrame(step) : 0;
    }

    // Off screen or while an import runs, the clock stops; then it carries on.
    $effect(() => {
        const go = (playing || settling > 0) && visible && !waiting;
        if (go && !rafId) {
            lastTs = 0;
            rafId = requestAnimationFrame(step);
        } else if (!go && rafId) {
            cancelAnimationFrame(rafId);
            rafId = 0;
        }
    });

    onMount(() => {
        const observer = new IntersectionObserver(
            (entries) => (visible = entries[0].isIntersecting),
            { threshold: 0.1 }
        );
        if (stage) observer.observe(stage);
        return () => observer.disconnect();
    });
    onDestroy(() => {
        if (rafId) cancelAnimationFrame(rafId);
    });

    function togglePlay() {
        touched = true;
        trackControl(VIZ, 'playback', playing ? 'pause' : 'play');
        if (!playing && ended) moveTo(0, Infinity);
        playing = !playing;
        settle();
    }

    function scrub(value: number) {
        touched = true;
        trackControl(VIZ, 'scrub', 'drag');
        playing = false;
        moveTo(Math.max(0, Math.min(value, last)), 0);
        settle();
    }

    function scrubTo(event: PointerEvent) {
        if (!data) return;
        const box = (event.currentTarget as Element).getBoundingClientRect();
        scrub(Math.floor(((event.clientX - box.left) / box.width) * data.count));
    }

    function onLaneDown(event: PointerEvent) {
        if (event.button !== 0) return;
        (event.currentTarget as Element).setPointerCapture(event.pointerId);
        scrubTo(event);
    }

    function onLaneMove(event: PointerEvent) {
        if ((event.currentTarget as Element).hasPointerCapture(event.pointerId)) scrubTo(event);
    }

    /* ---------------------------------------------------------------- export */

    const naturalMs = $derived((data?.count ?? 0) * (1000 / speed));
    const exportMs = $derived(clipDurationMs(naturalMs));
    let before = { at: 0, playing: false };
    const nextRepaint = () => new Promise<void>((done) => requestAnimationFrame(() => done()));

    const shareSource = $derived<ShareSource>({
        name: VIZ,
        title: 'Timelapse',
        element: () => stage,
        animation: {
            durationMs: exportMs,
            // How much faster than one month a second the clip runs once its
            // length is settled: what its frame rate is reckoned from.
            speed: (data?.count ?? 0) / (exportMs / 1000) / DEFAULT_SPEED,
            begin: () => {
                before = { at, playing };
                playing = false;
            },
            end: () => {
                moveTo(before.at, Infinity);
                playing = before.playing;
            },
            // The charts ease by the clip's own time, however long a frame
            // takes to encode. The map draws on its own loop: wait for it
            // before calling the frame done.
            seek: async (t) => {
                const index = t * last;
                const moved = ((index - at) / last) * exportMs;
                moveTo(index, moved > 0 ? moved : Infinity);
                await tick();
                if (!path) return;
                await nextRepaint();
                await nextRepaint();
            },
        },
    });

    /* ---------------------------------------------------------------- tiles */

    /** What ticks over at the top: everything that adds up. */
    const counters = $derived(totals?.series.filter((series) => series.kind !== 'mean') ?? []);
    /** The narrowest a counter is before its words are cut, and the gap between two. */
    const COUNTER = { width: 96, gap: 6 };
    let countersWidth = $state(0);
    /** How many to a row: all of them, or rows as even as they can be. */
    const counterColumns = $derived.by(() => {
        const fitting = Math.floor((countersWidth + COUNTER.gap) / (COUNTER.width + COUNTER.gap));
        const rows = Math.ceil(counters.length / Math.max(1, fitting));
        return Math.max(1, Math.ceil(counters.length / Math.max(1, rows)));
    });
    const recentOf = (id: IndicatorId) => data?.series.find((series) => series.id === id);

    /** Whether any leg says how it was travelled: a watch and a bare track do not. */
    const travelKnown = $derived(
        rows.tallies.travel
            ? Array.from(rows.tallies.travel.name).some((kind) => kind !== ACTIVITY_OTHER)
            : false
    );

    /** The indicators the spiral can wind: a figure a day each. */
    const daily = $derived(
        INDICATORS.filter(({ id, kind }) => kind === 'sum' && rows.amounts[id]?.length)
    );
    let spiralPick = $state<IndicatorId | null>(null);
    const spiral = $derived(
        daily.find(({ id }) => id === spiralPick) ??
            daily.find(({ id }) => id === 'steps') ??
            daily[0]
    );

    /** Its module's own days: the years before them would only push them outwards. */
    const spiralSpan = $derived.by(() => {
        const own = spiral && data?.coverage[spiral.module];
        if (!own || !data) return { first: '', count: 0, offset: 0 };
        return {
            first: own.first,
            count: daysBetween(own.first, own.last),
            offset: daysBetween(data.first, own.first) - 1,
        };
    });

    /** The two figures set against each other: the reader's, or two modules that have both. */
    let pairPick = $state<{ x: IndicatorId | null; y: IndicatorId | null }>({ x: null, y: null });
    const pair = $derived.by(() => {
        const series = data?.series ?? [];
        if (series.length < 2) return null;
        const of = (id: IndicatorId | null) => series.find((one) => one.id === id);
        const x = of(pairPick.x) ?? of('stepsADay') ?? series[0];
        const y =
            of(pairPick.y) ??
            (x.id !== 'restingRate' ? of('restingRate') : undefined) ??
            series.find((one) => one.module !== x.module) ??
            series.find((one) => one !== x)!;
        return { x, y, options: series.map(({ id }) => ({ key: id, label: NAMES[id] })) };
    });

    const NAMES: Record<IndicatorId, string> = {
        km: 'Kilometres',
        cities: 'Cities',
        listened: 'Listening',
        artists: 'Artists',
        watched: 'Watching',
        shows: 'Titles',
        conversations: 'Conversations',
        messages: 'Messages',
        searches: 'Searches',
        videos: 'Videos',
        photos: 'Photos',
        stepsADay: 'Steps a day',
        steps: 'Steps',
        restingRate: 'Heart at rest',
        sleepANight: 'Sleep a night',
        slept: 'Sleep',
    };

    type Tile =
        | 'dial'
        | 'map'
        | 'orbit'
        | 'race'
        | 'arcs'
        | 'spiral'
        | 'pair'
        | 'nights'
        | 'heart'
        | 'words';
    /** The tiles there is something to show on, the ones that need the most room first. */
    const tiles = $derived.by(() => {
        const { tallies, hours } = rows;
        const has: Record<Tile, boolean> = {
            dial: Object.keys(hours).length > 0,
            map: path !== null && path.count > 0,
            orbit: !!tallies.conversations?.day.length,
            race: !!tallies.artists?.day.length,
            arcs: (tallies.cities?.labels.length ?? 0) > 1,
            spiral: spiral !== undefined,
            pair: pair !== null,
            nights: !!rows.nights?.length,
            heart: !!tallies.heart?.day.length,
            words: !!tallies.words?.day.length,
        };
        return (Object.keys(has) as Tile[]).filter((tile) => has[tile]);
    });
    /** Two rows, unless a handful of tiles fits on one. */
    const TOP_TILES = 3;
    const tileRows = $derived(
        tiles.length <= TOP_TILES + 1
            ? [tiles]
            : [tiles.slice(0, TOP_TILES), tiles.slice(TOP_TILES)]
    );
    const recentDays = $derived(counted === SINCE_START ? null : `in ${windowLabel(counted)}`);
</script>

{#snippet tile(name: Tile)}
    {#if name === 'dial'}
        <BoardPanel
            title="Hours of the day"
            note="A ring for each module, each drawn to its own busiest hour. The one for health is sleep"
            weight={1.05}
        >
            <HourDial hours={rows.hours} {...span} {measure} {frame} />
        </BoardPanel>
    {:else if name === 'map' && path}
        <BoardPanel title="Everywhere so far" module="positions" weight={2.3}>
            <BoardMap {path} {frame} window={counted} viz={VIZ} onMove={settle} />
            {#if rows.tallies.travel && travelKnown}
                <TravelSplit travel={rows.tallies.travel} {...span} {index} />
            {/if}
        </BoardPanel>
    {:else if name === 'orbit' && rows.tallies.conversations && rows.sent}
        <BoardPanel
            title="Conversations"
            note="As large as their messages, and closer the more there are. The coloured part of each ring is what you sent"
            module="messages"
            weight={1.3}
        >
            <ConversationOrbit
                conversations={rows.tallies.conversations}
                sent={rows.sent}
                {...span}
                {frame}
            />
        </BoardPanel>
    {:else if name === 'race' && rows.tallies.artists}
        <BoardPanel title="Most played artists" module="listening" weight={1.2}>
            <ArtistRace artists={rows.tallies.artists} {...span} {measure} {frame} />
        </BoardPanel>
    {:else if name === 'arcs' && rows.tallies.cities}
        <BoardPanel
            title="Where you woke up"
            note="Nights in each town, and an arc for each move between two mornings"
            module="positions"
            weight={1.15}
        >
            <CityArcs cities={rows.tallies.cities} {...span} {frame} />
        </BoardPanel>
    {:else if name === 'spiral' && spiral && data}
        <BoardPanel
            title="Day by day"
            note="A turn a year. Click a day to go to it"
            module={spiral.module}
        >
            {#snippet tools()}
                <BoardSelect
                    label="Spiral figure"
                    options={daily.map(({ id }) => ({ key: id, label: NAMES[id] }))}
                    value={spiral.id}
                    onPick={(id) => {
                        trackControl(VIZ, 'spiral', id);
                        spiralPick = id;
                    }}
                />
            {/snippet}
            <DaySpiral
                amounts={rows.amounts[spiral.id] ?? []}
                indicator={spiral}
                first={spiralSpan.first}
                count={spiralSpan.count}
                offset={spiralSpan.offset}
                {measure}
                {frame}
                onSeek={scrub}
            />
        </BoardPanel>
    {:else if name === 'pair' && pair}
        <BoardPanel title="One against the other" module={pair.y.module} weight={1.25}>
            <div class="pair">
                {#each ['y', 'x'] as const as axis (axis)}
                    <span class={axis}>
                        <BoardSelect
                            label={axis === 'x' ? 'Across' : 'Up'}
                            options={pair.options}
                            value={pair[axis].id}
                            onPick={(id) => {
                                trackControl(VIZ, `pair-${axis}`, id);
                                pairPick[axis] = id;
                            }}
                        />
                    </span>
                {/each}
                <FigurePair x={pair.x} y={pair.y} {measure} {frame} />
            </div>
        </BoardPanel>
    {:else if name === 'nights' && rows.nights}
        <BoardPanel
            title="Nights"
            note="A row a night, the latest on top. The lines are the average hours a night began and ended at"
            module="health"
            weight={0.9}
        >
            <NightRows nights={rows.nights} {firstMs} window={counted} {frame} />
        </BoardPanel>
    {:else if name === 'heart' && rows.tallies.heart}
        <BoardPanel
            title="Heart"
            note="It beats at the resting rate; the curve is the average of each hour of the day"
            module="health"
            weight={1.02}
        >
            <HeartBeat
                hours={rows.tallies.heart}
                resting={recentOf('restingRate')}
                {...span}
                {frame}
            />
        </BoardPanel>
    {:else if name === 'words' && rows.tallies.words}
        <BoardPanel title="Searched for" module="activity" weight={1.05}>
            <SearchWords words={rows.tallies.words} {...span} {frame} />
        </BoardPanel>
    {/if}
{/snippet}

<div class="timelapse">
    {#if data && totals && day}
        <div class="stage" class:short={tileRows.length === 1} bind:this={stage}>
            <div class="head">
                <div class="date">
                    <p class="month">{formatMonth(day)}</p>
                    <p class="counted">
                        {formatShortDay(windowStart(data, index))} – {formatShortDay(day)}
                    </p>
                </div>
                <div class="controls" data-export-hide>
                    <button type="button" class="chip-btn primary" onclick={togglePlay}>
                        {playing ? 'Pause' : ended && last > 0 ? 'Play again' : 'Play'}
                    </button>
                    <div class="choice">
                        <span class="choice-name" aria-hidden="true">Speed</span>
                        <ChipGroup
                            label="Speed"
                            options={TIMELAPSE_SPEEDS.map((key) => ({
                                key,
                                label: speedLabel(key),
                            }))}
                            value={speed}
                            onPick={(key) => {
                                touched = true;
                                trackControl(VIZ, 'speed', key);
                                speed = key;
                            }}
                        />
                    </div>
                    <div class="choice">
                        <span class="choice-name" aria-hidden="true">Count over</span>
                        <ChipGroup
                            label="Count over"
                            options={TIMELAPSE_WINDOWS.map((key) => ({
                                key,
                                label: windowLabel(key),
                            }))}
                            value={counted}
                            onPick={(key) => {
                                touched = true;
                                trackControl(VIZ, 'window', key);
                                counted = key;
                                settle();
                            }}
                        />
                    </div>
                    <a href={resolve('/calendar')} onclick={() => calendarStore.selectDay(day)}>
                        Open this day in the calendar
                    </a>
                </div>
                <div class="share" data-export-hide>
                    <ShareMenu source={shareSource} vizId={VIZ} floating={false} />
                </div>
            </div>

            <div
                class="counters"
                bind:clientWidth={countersWidth}
                style:--columns={counterColumns}
                style:gap="{COUNTER.gap}px"
            >
                {#each counters as series (series.id)}
                    {@const total = figureBetween(series, at)}
                    {@const recent = recentOf(series.id)}
                    {@const note = outsideNote(data.coverage[series.module], day)}
                    <button
                        type="button"
                        class="counter"
                        class:outside={note !== null}
                        data-module={series.module}
                        title={INDICATOR_NOTES[series.id]}
                        aria-pressed={lanes.some((lane) => lane.drawn.id === series.id)}
                        onclick={() => {
                            trackControl(VIZ, 'indicator', series.id);
                            picked[series.module] = series.id;
                        }}
                    >
                        <span class="value">{indicatorText(series.id, total, measure)}</span>
                        <span class="unit">
                            {indicatorName(series.id, total, { measure, window: SINCE_START })}
                        </span>
                        <span class="recent">
                            {#if note}
                                {note}
                            {:else if recent && recentDays}
                                {indicatorText(
                                    series.id,
                                    figureAt(recent, index, counted),
                                    measure
                                )}
                                {recentDays}
                            {/if}
                        </span>
                    </button>
                {/each}
            </div>

            {#each tileRows as row, r (r)}
                <div class="tiles" class:tall={r === 0}>
                    {#each row as name (name)}
                        {@render tile(name)}
                    {/each}
                </div>
            {/each}

            <div class="lanes">
                {#each lanes as { module, drawn } (module.id)}
                    <div class="row" data-module={module.id}>
                        <span class="name">
                            <Icon name={module.icon} size={13} />
                            <span>{NAMES[drawn.id]}</span>
                        </span>
                        <!-- The slider under the lanes is the way in without a pointer. -->
                        <div
                            class="lane"
                            role="presentation"
                            onpointerdown={onLaneDown}
                            onpointermove={onLaneMove}
                        >
                            <TimelapseLane series={drawn} window={counted} {at} {years} />
                        </div>
                    </div>
                {/each}
                <div class="axis" bind:clientWidth={laneWidth} aria-hidden="true">
                    {#each years as { year, share }, i (year)}
                        {#if i % yearStep === 0}
                            <span style:left="{share * 100}%">{year}</span>
                        {/if}
                    {/each}
                </div>
                <div class="over" aria-hidden="true">
                    <div class="playhead" style:left="{((at + 0.5) / data.count) * 100}%"></div>
                </div>
                <div class="scrub" data-export-hide>
                    <Scrubber
                        value={index}
                        max={last}
                        step={1}
                        label="Day"
                        valueText={formatDay(day)}
                        onScrub={scrub}
                    />
                </div>
            </div>
        </div>
    {:else}
        <p class="empty">No day recorded.</p>
    {/if}
</div>

<style>
    .timelapse {
        --names: 118px;
    }

    /* The whole board in the window where it is wide enough for its rows: what
       moves together is seen together. */
    .stage {
        display: flex;
        flex-direction: column;
        gap: 10px;
        height: max(700px, calc(100vh - 88px));
        min-height: 0;
    }

    .head,
    .controls,
    .choice {
        display: flex;
        align-items: center;
    }

    .head {
        gap: 8px 20px;
    }

    .controls {
        flex: 1;
        flex-wrap: wrap;
        gap: 6px 18px;
    }

    .choice {
        gap: 7px;
    }

    .choice-name,
    .controls a {
        font-size: var(--text-small);
        color: hsl(var(--muted-foreground));
        white-space: nowrap;
    }

    .controls a {
        text-decoration: underline;
        text-underline-offset: 3px;
    }

    .controls a:hover {
        color: hsl(var(--foreground));
    }

    .month,
    .counted,
    .empty {
        margin: 0;
    }

    /* As wide as the longest month, so what follows holds still. */
    .date {
        flex: none;
        width: 178px;
    }

    .month {
        font-family: var(--font-display);
        font-size: var(--text-title);
        font-weight: 700;
        line-height: 1.1;
        letter-spacing: -0.02em;
        white-space: nowrap;
        color: hsl(var(--heading));
        font-variant-numeric: tabular-nums;
    }

    .counted {
        font-size: var(--text-label);
        line-height: 1.4;
        white-space: nowrap;
        color: hsl(var(--muted-foreground));
        font-variant-numeric: tabular-nums;
    }

    .empty {
        color: hsl(var(--muted-foreground));
    }

    .counters {
        display: grid;
        grid-template-columns: repeat(var(--columns), minmax(0, 1fr));
    }

    .counter {
        display: flex;
        flex-direction: column;
        min-width: 0;
        padding: 7px 8px 8px;
        border: 0;
        border-radius: var(--radius-md);
        text-align: left;
        cursor: pointer;
        background: hsl(var(--card));
        transition: background-color 0.15s;
    }

    .counter:hover {
        background: hsl(var(--secondary));
    }

    .counter span {
        overflow: hidden;
        white-space: nowrap;
        text-overflow: ellipsis;
        font-variant-numeric: tabular-nums;
    }

    .counter .value {
        font-family: var(--font-display);
        /* The longest figure, in the narrowest counter. */
        font-size: clamp(1rem, 1.18vw, var(--text-figure));
        font-weight: 700;
        line-height: 1.15;
        letter-spacing: -0.02em;
        color: hsl(var(--foreground));
    }

    /* The one its module's curve draws takes the curve's colour. */
    .counter[aria-pressed='true'] .value {
        color: var(--module-accent);
    }

    .counter .unit {
        font-size: var(--text-label);
        line-height: 1.35;
        color: hsl(var(--foreground));
    }

    .counter .recent {
        min-height: 1.35em;
        font-size: var(--text-label);
        line-height: 1.35;
        color: hsl(var(--muted-foreground));
    }

    /* A module whose days have not started, or have ended, steps back. By
       colour rather than opacity, which the exported picture would not read
       off a parent. */
    .outside .value,
    .outside .unit,
    .outside[aria-pressed='true'] .value {
        color: hsl(var(--muted-foreground) / 0.65);
    }

    .tiles {
        flex: 1 1 0;
        display: flex;
        gap: 10px;
        min-height: 0;
    }

    .tiles.tall {
        flex-grow: 1.45;
    }

    /* One row of tiles would be all height. */
    .stage.short {
        height: auto;
    }

    .short .tiles {
        flex: none;
        height: 420px;
    }

    /* Each figure is picked where its axis is named: over the plot, and under it. */
    .pair {
        position: relative;
        flex: 1;
        min-height: 0;
        display: flex;
        flex-direction: column;
        gap: 4px;
    }

    .pair .y {
        display: flex;
    }

    .pair .x {
        position: absolute;
        z-index: 1;
        bottom: 0;
        left: 50%;
        display: flex;
        transform: translateX(-50%);
    }

    .lanes {
        position: relative;
        display: flex;
        flex-direction: column;
        gap: 2px;
    }

    .row {
        display: grid;
        grid-template-columns: var(--names) minmax(0, 1fr);
        align-items: center;
        height: 19px;
    }

    .name {
        display: flex;
        align-items: center;
        gap: 6px;
        font-size: var(--text-label);
        white-space: nowrap;
        color: hsl(var(--foreground));
    }

    .name :global(svg) {
        color: var(--module-accent);
    }

    .lane {
        height: 100%;
        cursor: ew-resize;
        touch-action: pan-y;
    }

    .axis {
        position: relative;
        height: 14px;
        margin-left: var(--names);
        overflow: hidden;
    }

    .axis span {
        position: absolute;
        padding-left: 4px;
        font-size: var(--text-label);
        line-height: 14px;
        color: hsl(var(--muted-foreground));
        font-variant-numeric: tabular-nums;
    }

    .over {
        position: absolute;
        top: 0;
        bottom: 14px;
        left: var(--names);
        right: 0;
        pointer-events: none;
    }

    .playhead {
        position: absolute;
        top: 0;
        bottom: 0;
        width: 1.5px;
        margin-left: -0.75px;
        background: hsl(var(--foreground));
    }

    .scrub {
        margin: 0 -6px 0 calc(var(--names) - 6px);
        line-height: 0;
    }

    .timelapse :focus-visible {
        outline: 2px solid hsl(var(--ring));
        outline-offset: 2px;
    }

    @media (max-width: 1240px) {
        .head {
            flex-wrap: wrap;
        }

        .controls {
            order: 1;
            flex-basis: 100%;
        }

        .share {
            margin-left: auto;
        }
    }

    /* Too narrow for the rows: the tiles wrap and the page scrolls. */
    @media (max-width: 1099px) {
        .stage {
            height: auto;
        }

        .tiles,
        .tiles.tall,
        .short .tiles {
            flex: none;
            flex-wrap: wrap;
            height: auto;
        }
    }

    @media (max-width: 767px) {
        .timelapse {
            --names: 26px;
        }

        .name span {
            display: none;
        }

        .counters {
            grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
        }
    }
</style>
