import type { DayMark } from '#lib/components/guide/DayLine.svelte';
import type { RankedRow } from '#lib/components/guide/RankedBars.svelte';
import type {
    DayViewing,
    NamedMinutes,
    Run,
    SeriesDay,
} from '#lib/data/queries/watchingGuideQueries.ts';
import type { DeviceFamily } from '#lib/types/watching.ts';
import { DAY_MS, dayMs, formatDay, pad } from '#lib/utils/dates.ts';
import { formatDuration } from '#lib/utils/duration.ts';
import type { RecordLine } from './jsonListing';

/**
 * What the watching guides work out from its queries before drawing: plain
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
    episodeNumber: 3,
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

/** The longest a line of a title is, to fit a phone. */
const VALUE_WIDTH = 28;

/** The rows of a file, the title on as many lines as it takes, level with one another. */
function listing(file: RecordLine, cells: RecordLine[]): RecordLine[] {
    // The names are padded to the longest, and " = " follows.
    const keyWidth = Math.max(...cells.map(({ key }) => key!.length)) + 3;
    return [file, ...cells.flatMap((line) => wrapped(line, keyWidth))];
}

function wrapped(line: RecordLine, keyWidth: number): RecordLine[] {
    const lines = [''];
    // "(Episode 3)" stays in one piece.
    for (const word of line.value.split(/ (?!\d+\)$)/)) {
        const longer = `${lines.at(-1)} ${word}`.trimStart();
        if (longer.length > VALUE_WIDTH && lines.at(-1) !== '') lines.push(word);
        else lines[lines.length - 1] = longer;
    }
    return lines.map((value, index) => ({
        indent: 1,
        ...(index === 0 ? { key: line.key, value } : { value: ' '.repeat(keyWidth) + value }),
        tone: 'plain',
        // The note after the last.
        ...(index === lines.length - 1 && { note: line.note }),
    }));
}

const UTC_NOTE = 'In UTC in the file, on your clock here';

/** A Netflix row, the columns worth a word: the sitting picked, or an invented one. */
export function netflixRowListing(viewing: DayViewing | null): RecordLine[] {
    const row = viewing ?? EXAMPLE;
    return listing(
        { value: 'ViewingActivity.csv', tone: 'plain', note: 'A row per sitting, latest first' },
        [
            cell('Profile Name', row.profile, 'Whose it is, on a shared account'),
            cell('Start Time', row.at, UTC_NOTE),
            cell('Duration', exportLength(row.seconds), 'How long you watched'),
            cell(
                'Attributes',
                row.autoplayed ? 'Autoplayed: user action: None;' : '',
                row.autoplayed ? 'It started by itself' : 'Empty: you pressed play'
            ),
            cell('Title', row.title, 'Series, season and episode, or a film’s name'),
            cell('Device Type', row.device ?? '', 'What you watched it on'),
            cell('Country', row.country ?? '', 'Where you were'),
        ]
    );
}

/** The same for Prime Video, out of some sixty columns. */
export function primeRowListing(viewing: DayViewing | null): RecordLine[] {
    const row = viewing ?? {
        ...EXAMPLE,
        title: 'Low Tide-The Harbour - Season 2',
        profile: 'Adult',
        device: 'Fire TV Stick 4K',
    };
    return listing({ value: 'Viewing History.csv', tone: 'plain', note: 'A row per sitting' }, [
        cell('Title', row.title, 'The episode, then the series; or a film’s name'),
        cell('Playback Start Datetime (UTC)', row.at, UTC_NOTE),
        cell('Seconds Viewed', String(row.seconds), 'How long you watched'),
        cell(
            'Is Autoplay',
            row.autoplayed === null ? 'Not Available' : row.autoplayed ? 'Yes' : 'No',
            'Whether it started by itself'
        ),
        cell('Profile Type', row.profile.toUpperCase(), 'An adult’s profile or a child’s'),
        cell('Device', row.device ?? 'Not Available', 'Several columns: the maker, the model'),
        cell('Country Code', row.country ?? 'Not Available', 'Where you were'),
    ]);
}

/** The same for Apple TV, out of some 120. */
export function appleTvRowListing(viewing: DayViewing | null): RecordLine[] {
    const row = viewing ?? { ...EXAMPLE, device: 'AppleTV14,1' };
    const film = !row.season && !row.episode && row.episodeNumber === null;
    return listing(
        { value: 'Video Play Activity.csv', tone: 'plain', note: 'A row each time a video stops' },
        [
            ...(film
                ? [cell('Content Title', row.show, 'The film')]
                : [
                      cell('Content Episode Name', row.show, 'The series, despite the name'),
                      cell('Content Season Name', row.season ?? '', 'Its season'),
                      cell(
                          'Episode Number',
                          String(row.episodeNumber ?? ''),
                          'Its place in the season'
                      ),
                      cell('Content Title', row.episode ?? '', 'The episode'),
                  ]),
            cell('UTC Start Time', row.at, UTC_NOTE),
            cell(
                'Feature Play Duration',
                String(row.seconds * 1000),
                'How long you watched, in milliseconds'
            ),
            cell('Hardware Model', row.device ?? '', 'What you watched it on'),
        ]
    );
}

/** A kind of device in a sentence, after "a". */
export const deviceWords = (family: DeviceFamily): string =>
    family === 'TV' ? 'TV' : family === 'Other' ? 'device of another kind' : family.toLowerCase();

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
