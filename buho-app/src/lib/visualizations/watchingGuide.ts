import type { DayMark } from '#lib/components/guide/DayLine.svelte';
import type { RankedRow } from '#lib/components/guide/RankedBars.svelte';
import type {
    DayViewing,
    NamedMinutes,
    Run,
    SeriesDay,
} from '#lib/data/queries/watchingGuideQueries.ts';
import { DAY_MS, dayMs, formatDay, pad } from '#lib/utils/dates.ts';
import { formatDuration } from '#lib/utils/duration.ts';
import type { RecordLine } from './jsonListing';

/**
 * What the watching guide works out from its queries before drawing: plain
 * functions over plain rows, so each figure the prose quotes can be tested.
 */

/** A sitting as the guide shows it before any export: invented, and nobody's. */
const EXAMPLE: DayViewing = {
    at: '2024-03-14 20:41:07',
    start: 20 * 60 + 41,
    seconds: 2874,
    profile: 'Robin',
    title: 'The Harbour: Season 2: Low Tide (Episode 3)',
    show: 'The Harbour',
    season: 'Season 2',
    episode: 'Low Tide',
    device: 'Living Room Smart TV',
    country: 'FR',
    autoplayed: false,
};

/** "00:47:54", as the export writes a length. */
export function exportLength(seconds: number): string {
    return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
        .map(pad)
        .join(':');
}

const cell = (key: string, value: string, note: string): RecordLine => ({
    indent: 1,
    key,
    value,
    tone: 'plain',
    note,
});

/** The columns' names as they are padded: the longest, and " = ". */
const KEY_WIDTH = 'Profile Name'.length + 3;
/** The longest a line of the title is, to fit a phone. */
const VALUE_WIDTH = 28;

/** The title, on as many lines as it takes, level with one another; the note after the last. */
function titleLines(title: string): RecordLine[] {
    const lines = [''];
    // "(Episode 3)" stays in one piece.
    for (const word of title.split(/ (?!\d+\)$)/)) {
        const longer = `${lines.at(-1)} ${word}`.trimStart();
        if (longer.length > VALUE_WIDTH && lines.at(-1) !== '') lines.push(word);
        else lines[lines.length - 1] = longer;
    }
    return lines.map((value, index) => ({
        indent: 1,
        ...(index === 0 ? { key: 'Title', value } : { value: ' '.repeat(KEY_WIDTH) + value }),
        tone: 'plain',
        ...(index === lines.length - 1 && {
            note: 'Series, season and episode, or a film’s name',
        }),
    }));
}

/** A row of the file, the columns worth a word: the sitting picked, or an invented one. */
export function viewingListing(viewing: DayViewing | null): RecordLine[] {
    const row = viewing ?? EXAMPLE;
    return [
        { value: 'ViewingActivity.csv', tone: 'plain', note: 'A row per sitting, latest first' },
        cell('Profile Name', row.profile, 'Whose it is, on a shared account'),
        cell('Start Time', row.at, 'In UTC in the file, on your clock here'),
        cell('Duration', exportLength(row.seconds), 'How long you watched'),
        cell(
            'Attributes',
            row.autoplayed ? 'Autoplayed: user action: None;' : '',
            row.autoplayed ? 'It started by itself' : 'Empty: you pressed play'
        ),
        ...titleLines(row.title),
        cell('Device Type', row.device ?? '', 'What you watched it on'),
        cell('Country', row.country ?? '', 'Where you were'),
    ];
}

/** The day's sittings on its line; past midnight, a bar stops at the edge. */
export function viewingMarks(viewings: DayViewing[]): DayMark[] {
    return viewings.map((viewing, index) => ({
        id: String(index),
        start: viewing.start,
        end: Math.min(1440, viewing.start + viewing.seconds / 60),
        title: viewing.show,
        lines: [
            [viewing.season, viewing.episode].filter(Boolean).join(' · '),
            `${viewing.at.slice(11, 16)}, for ${formatDuration(viewing.seconds / 60)}`,
        ].filter(Boolean),
    }));
}

/** The sitting a day opens on, by its place in the day: the longest. -1 without any. */
export function longestViewing(viewings: DayViewing[]): number {
    return viewings.reduce(
        (longest, { seconds }, index) =>
            longest < 0 || seconds > viewings[longest].seconds ? index : longest,
        -1
    );
}

/** What was watched under each name, as a ranked list. */
export function minuteRows(names: NamedMinutes[]): RankedRow[] {
    const top = Math.max(0, ...names.map(({ minutes }) => minutes));
    return names.map(({ name, minutes }) => ({
        id: name,
        label: name,
        figure: formatDuration(minutes),
        share: top > 0 ? minutes / top : 0,
    }));
}

/** The longest runs, as a ranked list by number of episodes. */
export function runRows(runs: Run[], limit = 8): RankedRow[] {
    const top = runs[0]?.episodes ?? 1;
    return runs.slice(0, limit).map(({ show, at, episodes, minutes }) => ({
        id: `${show}-${at}`,
        label: show,
        detail: `${formatDay(at)}, ${formatDuration(minutes)}`,
        figure: `${episodes.toLocaleString()} episodes`,
        share: episodes / top,
    }));
}

/** One series, from its first day to its last. */
export interface SeriesSpan {
    show: string;
    days: SeriesDay[];
    episodes: number;
    minutes: number;
    /** Days from the first to the last, both counted. */
    length: number;
}

/** Each series' days, in the order they were started. */
export function seriesSpans(days: SeriesDay[]): SeriesSpan[] {
    const spans = new Map<string, SeriesDay[]>();
    for (const day of days) spans.set(day.show, [...(spans.get(day.show) ?? []), day]);
    return [...spans].map(([show, own]) => ({
        show,
        days: own,
        episodes: own.reduce((sum, { episodes }) => sum + episodes, 0),
        minutes: own.reduce((sum, { minutes }) => sum + minutes, 0),
        length: Math.round((dayMs(own.at(-1)!.date) - dayMs(own[0].date)) / DAY_MS) + 1,
    }));
}
