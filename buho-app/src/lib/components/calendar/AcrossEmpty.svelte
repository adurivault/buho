<script lang="ts">
    import { resolve } from '$app/paths';
    import DropZone from '#lib/components/DropZone.svelte';
    import Welcome from '#lib/components/Welcome.svelte';
    import BigScreenNote from '#lib/components/handheld/BigScreenNote.svelte';
    import {
        CALENDAR_SHOTS,
        MAPPED_SHOTS,
        REPLAY_SHOTS,
        TIMELAPSE_SHOTS,
        type Preview,
    } from '#lib/shots.ts';
    import { deviceStore } from '#lib/stores/deviceStore.svelte.ts';

    /**
     * The welcome of a page that works across modules — the calendar, the
     * timelapse, the replay, Spotify Mapped — while nothing is loaded: what the page draws,
     * the questions it answers, the exports it needs, and the samples, which
     * are one person and so line up from one module to the next.
     *
     * The layout is the module welcomes' ({@link Welcome}), and so is the
     * register: the heading names what the page draws and the line under it
     * says how. None of them takes a module's colour: they hold no data of
     * their own.
     *
     * The calendar and the timelapse take any export. The replay needs positions to place
     * anything, and Spotify Mapped needs something to place on them as well
     * (listening, messages or Google activity), so their welcomes say so before
     * the visitor has gone to fetch the wrong export.
     *
     * None of them is kept from a phone, but each is drawn for a pointer on a
     * wide screen, so on a phone the welcome also offers the link to open it on
     * a computer, as an Explorer's poster does.
     */
    type AcrossPage = 'calendar' | 'timelapse' | 'replay' | 'mapped';

    interface Props {
        page: AcrossPage;
        onDemo: () => void;
        building: boolean;
    }

    let { page, onDemo, building }: Props = $props();

    interface Copy {
        subject: string;
        rest?: string;
        summary: string;
        questions: string[];
        preview: Preview;
        previewName: string;
        drop: { title: string; pickTitle: string; hint: string };
    }

    const ANY_EXPORT = {
        title: 'Drop any export here',
        pickTitle: 'Pick an export',
        hint: 'A .zip, a folder or loose files, from any service Buho reads.',
    };

    const COPY: Record<AcrossPage, Copy> = {
        calendar: {
            subject: 'All modules',
            rest: 'on one calendar',
            summary:
                'A lane per module for each year. Open a day to see it hour by hour, with its route on a map.',
            questions: [
                'What were you doing on a given day?',
                'How does one year compare with the next?',
            ],
            preview: CALENDAR_SHOTS,
            previewName: 'Calendar',
            drop: ANY_EXPORT,
        },
        timelapse: {
            subject: 'Your history',
            rest: 'day after day',
            summary:
                'It plays from the first day of your data to the last, on one dashboard. The map fills in, conversations swell and drift away, artists overtake one another.',
            questions: [
                'When were you in touch with the most people?',
                'Which months did you travel the furthest?',
            ],
            preview: TIMELAPSE_SHOTS,
            previewName: 'Timelapse',
            drop: ANY_EXPORT,
        },
        replay: {
            subject: 'Routes',
            rest: 'by time of day',
            summary:
                'All your days play at once on a 24-hour clock. Messages, tracks and searches appear where they happened.',
            questions: [
                'Where are you at a given hour, most days?',
                'Where do you send your messages from?',
            ],
            preview: REPLAY_SHOTS,
            previewName: 'Replay',
            drop: ANY_EXPORT,
        },
        mapped: {
            subject: 'Plays',
            rest: 'on the map',
            summary:
                'Each track you played, message you sent or received and Google search, placed where you were when it happened.',
            questions: [
                'Where do you listen to music the most?',
                'Where do you send your messages from?',
            ],
            preview: MAPPED_SHOTS,
            previewName: 'Spotify Mapped',
            drop: {
                title: 'Drop your exports here',
                pickTitle: 'Pick your exports',
                hint: 'Your location history, with your listening, messages or Google activity, as .zip files or folders.',
            },
        },
    };

    const copy = $derived(COPY[page]);
</script>

{#snippet bigScreen()}
    <BigScreenNote title="Best on a bigger screen" surface="{page}-welcome">
        Send yourself the link and open it on a computer.
    </BigScreenNote>
{/snippet}

<Welcome
    subject={copy.subject}
    rest={copy.rest}
    summary={copy.summary}
    questions={copy.questions}
    preview={copy.preview}
    previewName={copy.previewName}
    demo={{ onLoad: onDemo, building }}
    note={deviceStore.showcase ? bigScreen : undefined}
>
    {#snippet zone()}
        <DropZone surface="calendar" {...copy.drop} />
    {/snippet}

    {#snippet feeds()}
        {#if page === 'calendar' || page === 'timelapse'}
            <p>
                Works with any export Buho reads.
                <a href={resolve('sources')}>See which ones</a>
            </p>
        {:else if page === 'replay'}
            <p>
                Needs a <a href={resolve('positions/explore')}>location history</a>. Your
                <a href={resolve('messages/explore')}>messages</a>,
                <a href={resolve('listening/explore')}>listening</a> and
                <a href={resolve('activity/explore')}>Google activity</a> show on the map once loaded.
            </p>
        {:else}
            <p>
                Needs your <a href={resolve('positions/explore')}>location history</a>, and your
                <a href={resolve('listening/explore')}>listening</a>,
                <a href={resolve('messages/explore')}>messages</a> or
                <a href={resolve('activity/explore')}>Google activity</a> over the same dates.
            </p>
        {/if}
    {/snippet}
</Welcome>

<style>
    p {
        margin: 0;
    }

    a {
        color: hsl(var(--foreground));
        font-weight: 600;
        text-decoration: underline;
        text-underline-offset: 3px;
    }

    a:hover {
        text-decoration-thickness: 2px;
    }
</style>
