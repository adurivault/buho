<script lang="ts">
    // A first explorer: what a library holds — when, who, and how Photos scored
    // it — laid out so that what the module is for can be decided by looking at
    // real libraries. Nothing cross-filters yet.
    import ModuleEmptyState from '#lib/components/ModuleEmptyState.svelte';
    import MonthBars from '#lib/components/photos/MonthBars.svelte';
    import ScoreBand from '#lib/components/photos/ScoreBand.svelte';
    import WeekHours from '#lib/components/photos/WeekHours.svelte';
    import {
        getPhotosByHourWeekday,
        getPhotosPerMonth,
        getPhotosSummary,
        getScoreAvailability,
        getScoreByMonth,
        getTopPeople,
        type HourWeekdayCell,
        type MonthCount,
        type MonthScore,
        type PersonCount,
        type PhotosSummary,
        type ScoreAvailability,
    } from '#lib/data/queries/photosQueries.ts';
    import { moduleById } from '#lib/data/modules.ts';
    import { dataStore } from '#lib/stores/dataStore.svelte.ts';
    import type { PhotoScoreId } from '#lib/types/photos.ts';

    const module = moduleById('photos');
    const dbReady = $derived(dataStore.loaded.photos && !dataStore.isLoading);

    let summary = $state.raw<PhotosSummary | null>(null);
    let months = $state.raw<MonthCount[]>([]);
    let week = $state.raw<HourWeekdayCell[]>([]);
    let people = $state.raw<PersonCount[]>([]);
    let scores = $state.raw<ScoreAvailability[]>([]);
    let score = $state<PhotoScoreId | null>(null);
    let scoreMonths = $state.raw<MonthScore[]>([]);

    const currentScore = $derived(scores.find((s) => s.id === score) ?? null);
    const topPeople = $derived(Math.max(1, ...people.map((p) => p.photos)));

    async function loadScore(next: PhotoScoreId) {
        score = next;
        scoreMonths = await getScoreByMonth(next);
    }

    async function loadAll() {
        try {
            [summary, months, week, people, scores] = await Promise.all([
                getPhotosSummary(),
                getPhotosPerMonth(),
                getPhotosByHourWeekday(),
                getTopPeople(15),
                getScoreAvailability(),
            ]);
            if (scores.length) await loadScore(scores[0].id);
        } catch (error) {
            console.error('Failed to read the photos:', error);
        }
    }

    /**
     * How many photos are stored, from the inventory every import and removal
     * refreshes — so the page reads again when a library is added or taken out.
     */
    const stored = $derived(
        dataStore.inventory
            .flatMap((source) => source.holdings)
            .filter((holding) => holding.module === 'photos')
            .reduce((total, holding) => total + holding.rows, 0)
    );

    let readFor = -1;
    $effect(() => {
        const rows = stored;
        if (!dbReady || readFor === rows) return;
        readFor = rows;
        void loadAll();
    });

    const share = (part: number, total: number) =>
        total > 0 ? `${Math.round((part / total) * 100).toLocaleString()}%` : '–';

    const fullDay = (day: string | null) =>
        day
            ? new Date(`${day}T00:00:00`).toLocaleDateString(undefined, {
                  day: 'numeric',
                  month: 'short',
                  year: 'numeric',
              })
            : '–';
</script>

<div class="page">
    {#if !dbReady}
        <ModuleEmptyState {module} />
    {:else if !summary}
        <p class="note">Reading your photos…</p>
    {:else}
        <section class="figures" aria-label="The library at a glance">
            <div>
                <b>{summary.total.toLocaleString()}</b>
                <span>photos and videos</span>
            </div>
            <div>
                <b>{fullDay(summary.firstDay)}</b>
                <span>to {fullDay(summary.lastDay)}</span>
            </div>
            <div>
                <b>{share(summary.located, summary.total)}</b>
                <span>with a place</span>
            </div>
            <div>
                <b>{share(summary.withPeople, summary.total)}</b>
                <span>with a named person</span>
            </div>
            <div>
                <b>{summary.videos.toLocaleString()}</b>
                <span>videos</span>
            </div>
            <div>
                <b>{summary.screenshots.toLocaleString()}</b>
                <span>screenshots</span>
            </div>
            <div>
                <b>{summary.selfies.toLocaleString()}</b>
                <span>selfies</span>
            </div>
            <div>
                <b>{summary.favorites.toLocaleString()}</b>
                <span>favourites</span>
            </div>
        </section>

        <section class="panel wide">
            <h2>Every month</h2>
            <p class="note">Photos and videos taken each month. Hover a month for the split.</p>
            <MonthBars {months} />
        </section>

        <section class="panel">
            <h2>Through the week</h2>
            <p class="note">
                By the clock where each photo was taken. The strongest colour marks the busiest
                hours of this library.
            </p>
            <WeekHours cells={week} />
        </section>

        <section class="panel">
            <h2>People</h2>
            {#if people.length === 0}
                <p class="note">
                    No face in this library has a name yet. Photos names people once you tell it who
                    they are, in its People album.
                </p>
            {:else}
                <ol class="people">
                    {#each people as person (person.name)}
                        <li title="{fullDay(person.firstDay)} – {fullDay(person.lastDay)}">
                            <span class="name">{person.name}</span>
                            <span class="bar" style:width="{(person.photos / topPeople) * 100}%"
                            ></span>
                            <span class="count">{person.photos.toLocaleString()}</span>
                        </li>
                    {/each}
                </ol>
            {/if}
        </section>

        <section class="panel wide">
            <h2>Scores</h2>
            {#if scores.length === 0}
                <p class="note">This library carries none of the scores Photos computes.</p>
            {:else}
                <label class="picker">
                    Score
                    <select
                        value={score}
                        onchange={(event) =>
                            loadScore(
                                (event.currentTarget as HTMLSelectElement).value as PhotoScoreId
                            )}
                    >
                        {#each scores as option (option.id)}
                            <option value={option.id}>{option.label}</option>
                        {/each}
                    </select>
                    {#if currentScore}
                        <span class="note">
                            {currentScore.scored.toLocaleString()} photos scored
                        </span>
                    {/if}
                </label>
                <p class="note">
                    Photos scores every picture with its own models and does not say how. The line
                    is the month's median photo, the band the middle half of them.
                </p>
                <ScoreBand months={scoreMonths} label={currentScore?.label ?? ''} />
            {/if}
        </section>
    {/if}
</div>

<style>
    .page {
        padding: 1rem;
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        align-content: start;
        gap: 1rem;
        color: hsl(var(--foreground));
        background: var(--bg-primary, hsl(var(--background)));
        min-height: 100%;
    }

    .page > :global(*:not(.panel)) {
        grid-column: 1 / -1;
    }

    .figures {
        display: flex;
        flex-wrap: wrap;
        gap: 0.75rem 2rem;
    }

    .figures div {
        display: flex;
        flex-direction: column;
    }

    .figures b {
        font-family: var(--font-display);
        font-size: var(--text-figure);
        font-weight: 600;
        color: var(--module-accent);
        font-variant-numeric: tabular-nums;
    }

    .figures span {
        font-size: var(--text-label);
        color: hsl(var(--muted-foreground));
    }

    .panel {
        display: flex;
        flex-direction: column;
        gap: 0.5rem;
        padding: 0.9rem 1rem;
        border: 1px solid hsl(var(--border));
        border-radius: var(--radius-md);
        background: hsl(var(--card));
        min-width: 0;
    }

    .panel.wide {
        grid-column: 1 / -1;
    }

    h2 {
        margin: 0;
        font-family: var(--font-display);
        font-size: var(--text-subheading);
        font-weight: 600;
        color: hsl(var(--heading));
    }

    .note {
        margin: 0;
        font-size: var(--text-label);
        line-height: 1.4;
        color: hsl(var(--muted-foreground));
    }

    .people {
        list-style: none;
        margin: 0;
        padding: 0;
        display: grid;
        grid-template-columns: minmax(6rem, max-content) 1fr auto;
        align-items: center;
        gap: 0.3rem 0.6rem;
        font-size: var(--text-small);
    }

    .people li {
        display: contents;
    }

    .people .name {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }

    .people .bar {
        height: 0.6rem;
        border-radius: 0 var(--radius-sm) var(--radius-sm) 0;
        background: var(--module-fill);
    }

    .people .count {
        font-variant-numeric: tabular-nums;
        color: hsl(var(--muted-foreground));
    }

    .picker {
        display: flex;
        align-items: center;
        gap: 0.5rem;
        font-size: var(--text-label);
        color: hsl(var(--muted-foreground));
    }

    .picker select {
        font: inherit;
        font-size: var(--text-small);
        color: hsl(var(--foreground));
        background: hsl(var(--background));
        border: 1px solid hsl(var(--border));
        border-radius: var(--radius-sm);
        padding: 0.15rem 0.35rem;
    }

    @media (max-width: 900px) {
        .page {
            grid-template-columns: minmax(0, 1fr);
        }
    }
</style>
