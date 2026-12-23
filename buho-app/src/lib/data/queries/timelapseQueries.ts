/**
 * What the timelapse counts, a day at a time over the whole history: a figure a
 * day for what adds up, and each day's names for what is counted once however
 * often it comes back — a conversation, an artist, a city.
 *
 * The days are the calendar's, and so are the kilometres, the minutes and the
 * city a day began in: the reads are the same (see `calendarQueries`).
 *
 * Takes `loaded` like every calendar read: a module that is not loaded sends no
 * SQL.
 */
import type { DayTallies } from '#lib/calendar/tally.ts';
import type { TimelapseRows } from '#lib/calendar/timelapse.ts';
import { coverageOf } from '#lib/calendar/years.ts';
import { sleptByDay } from '#lib/calendar/nights.ts';
import type { PositionDay } from '#lib/calendar/yearData.ts';
import { DAY_MS, dayMs } from '#lib/utils/dates.ts';
import type { PathRows } from '#lib/visualizations/timelapseBoard.ts';
import { query, queryColumnar } from '../db';
import { measureConditions, measureSql, type Measure } from '../sql/measure';
import {
    getDailyCounts,
    getPositionDays,
    getYearSummaries,
    HEART_RATE,
    KM_SQL,
    PLACED_SQL,
    QUARTER_SQL,
    WATCHED_MINUTES_SQL,
    type LoadedModules,
} from './calendarQueries';
import { slotsWithin, WATCHED_STRETCHES_SQL, whereClause, type DayAmount } from './common';
import { ACTIVITY_KIND_SQL, ACTIVITY_KINDS } from './positionsQueries';
import { getNights } from './sleepQueries';

/** A search of any kind, as on the replay. */
const SEARCHES = `service IN ('search', 'image-search', 'video-search')`;
/** A video watched, as the activity guide counts them: the ads left out. */
const VIDEOS = `service = 'youtube' AND action = 'watched' AND NOT COALESCE(is_ad, FALSE)`;

/**
 * Everything the timelapse counts, for the loaded modules.
 *
 * @param measure what listening counts — `listeningMeasure.measure`.
 */
export async function getTimelapseRows(
    loaded: LoadedModules,
    measure: Measure = 'minutes'
): Promise<TimelapseRows> {
    const coverage = coverageOf(await getYearSummaries(loaded, measure));
    const rows: TimelapseRows = { coverage, amounts: {}, tallies: {}, hours: {} };
    const { amounts, tallies, hours } = rows;

    if (coverage.positions) {
        const { first, last } = coverage.positions;
        const days = await getPositionDays({ startDate: first, endDate: last });
        amounts.km = days.map(({ date, km }) => ({ date, value: km }));
        tallies.cities = cityTallies(days);
        tallies.travel = await getTravel();
        hours.positions = await getHours('positions', KM_SQL, [PLACED_SQL]);
    }
    if (coverage.listening) {
        const counted = measureConditions(measure);
        amounts.listened = await getDailyCounts('plays', measureSql(measure), undefined, counted);
        tallies.artists = await getArtists(measure);
        hours.listening = await getHours('plays', measureSql(measure), counted);
    }
    if (coverage.watching) {
        amounts.watched = await getDailyCounts('viewings', WATCHED_MINUTES_SQL);
        tallies.shows = await getShows();
        hours.watching = await getHours(slotsWithin(WATCHED_STRETCHES_SQL, 60), 'SUM(lasted)');
    }
    if (coverage.messages) {
        amounts.messages = await getDailyCounts('messages', 'COUNT(*)');
        const { sent, ...conversations } = await getConversations();
        tallies.conversations = conversations;
        rows.sent = sent;
        hours.messages = await getHours('messages', 'COUNT(*)');
    }
    if (coverage.activity) {
        amounts.searches = await getDailyCounts('google_activity', 'COUNT(*)', undefined, [
            SEARCHES,
        ]);
        amounts.videos = await getDailyCounts('google_activity', 'COUNT(*)', undefined, [VIDEOS]);
        tallies.words = await getWords();
        hours.activity = await getHours('google_activity', 'COUNT(*)');
    }
    if (coverage.photos) {
        amounts.photos = await getDailyCounts('photos', 'COUNT(*)');
        hours.photos = await getHours('photos', 'COUNT(*)');
    }
    if (coverage.steps) {
        amounts.steps = await getDailyCounts('steps', 'SUM(steps)');
        amounts.stepsADay = amounts.steps;
        hours.steps = await getHours('steps', 'SUM(steps)');
    }
    if (coverage.health) {
        amounts.restingRate = await getRestingRates();
        tallies.heart = await getHours('health_readings', 'AVG(value)', [
            `metric = '${HEART_RATE}'`,
        ]);
        const nights = await getNights();
        if (nights.length > 0) {
            rows.nights = nights;
            amounts.slept = [...sleptByDay(nights)].map(([date, value]) => ({ date, value }));
            amounts.sleepANight = amounts.slept;
            hours.health = await getHours(slotsWithin(ASLEEP_SQL, 60), 'SUM(lasted)');
        }
    }
    return rows;
}

/** A row's day, counted from 1970. */
const DAY_SQL = 'CAST(epoch(date) / 86400 AS INTEGER)';

/** Rows of `day`, `name` and `value`, by day, with each name numbered as it first comes. */
function numbered(
    columns: Record<string, ArrayLike<unknown>>,
    label: ArrayLike<unknown> = columns.name
): DayTallies {
    const numbers = new Map<unknown, number>();
    const labels: string[] = [];
    const name = Array.from(columns.name, (key, row) => {
        let number = numbers.get(key);
        if (number === undefined) {
            number = numbers.size;
            numbers.set(key, number);
            labels.push(String(label[row]));
        }
        return number;
    });
    return {
        day: columns.day as ArrayLike<number>,
        name,
        value: columns.value as ArrayLike<number>,
        labels,
    };
}

/** What each hour of each day held; a silent hour has no row. */
async function getHours(
    from: string,
    figure: string,
    conditions: string[] = []
): Promise<DayTallies> {
    const { columns } = await queryColumnar(`
        SELECT
            ${DAY_SQL} AS day,
            CAST(hour(timestamp) AS INTEGER) AS name,
            CAST(${figure} AS DOUBLE) AS value
        FROM ${from}
        ${whereClause(conditions)}
        GROUP BY date, hour(timestamp)
        HAVING ${figure} > 0
        ORDER BY day
    `);
    return {
        day: columns.day as ArrayLike<number>,
        name: columns.name as ArrayLike<number>,
        value: columns.value as ArrayLike<number>,
        labels: [],
    };
}

/** What was slept, as stretches for `slotsWithin`. */
const ASLEEP_SQL =
    'SELECT timestamp AS opens, end_timestamp AS closes FROM sleep WHERE slept_minutes > 0';

/**
 * What each artist was played for on each day, in `measure`. A play without a
 * length still names its artist, for zero minutes. Podcasts are left out: their
 * "artist" is the show.
 */
async function getArtists(measure: Measure): Promise<DayTallies> {
    const { columns } = await queryColumnar(`
        SELECT
            ${DAY_SQL} AS day,
            artist_name AS name,
            CAST(COALESCE(${measureSql(measure)}, 0) AS DOUBLE) AS value
        FROM plays
        WHERE artist_name IS NOT NULL AND media_type IS DISTINCT FROM 'podcast'
        GROUP BY date, artist_name
        ORDER BY day, artist_name
    `);
    return numbered(columns);
}

/** What was watched of each series and film on each day, in minutes. */
async function getShows(): Promise<DayTallies> {
    const { columns } = await queryColumnar(`
        SELECT ${DAY_SQL} AS day, show_title AS name, ${WATCHED_MINUTES_SQL} AS value
        FROM viewings
        GROUP BY date, show_title
        ORDER BY day, show_title
    `);
    return numbered(columns);
}

/** Each conversation's messages on each day, and how many of them the reader sent. */
async function getConversations(): Promise<DayTallies & { sent: ArrayLike<number> }> {
    const { columns } = await queryColumnar(`
        SELECT
            ${DAY_SQL} AS day,
            network || ':' || thread AS name,
            ANY_VALUE(contact) AS label,
            CAST(COUNT(*) AS DOUBLE) AS value,
            CAST(COUNT(*) FILTER (WHERE direction = 'sent') AS DOUBLE) AS sent
        FROM messages
        GROUP BY date, network, thread
        ORDER BY day, name
    `);
    return { ...numbered(columns, columns.label), sent: columns.sent as ArrayLike<number> };
}

/** The kilometres of each day by means of travel, numbered as `ACTIVITY_KINDS`. */
async function getTravel(): Promise<DayTallies> {
    const { columns } = await queryColumnar(`
        SELECT ${DAY_SQL} AS day, kind AS name, CAST(${KM_SQL} AS DOUBLE) AS value
        FROM (
            SELECT date, segment_type, distance_meters, CAST(${ACTIVITY_KIND_SQL} AS INTEGER) AS kind
            FROM (
                SELECT *, lower(trim(COALESCE(CAST(activity_type AS VARCHAR), ''))) AS a
                FROM positions
                WHERE ${PLACED_SQL}
            )
        )
        GROUP BY date, kind
        HAVING ${KM_SQL} > 0
        ORDER BY day
    `);
    return {
        day: columns.day as ArrayLike<number>,
        name: columns.name as ArrayLike<number>,
        value: columns.value as ArrayLike<number>,
        labels: [...ACTIVITY_KINDS],
    };
}

/** How many words the searches' panel has room for. */
const WORDS = 60;
/** Words that say nothing of what was looked for, in the languages Buho's exports come in most. */
const FILLER_WORDS =
    `the and for with how what when where why who are was does can you your from this that not
    les des une aux dans pour sur avec sans par que qui quoi est sont pas plus comment quand
    pourquoi quel quelle mon mes ton son ses nos vos leur entre
    der die das und ein eine mit von wie was ist
    los las del una con por para como que`.split(/\s+/);

/**
 * How many searches of each day hold each word, for the words that ever counted
 * most: the ones with the best single month, so a trip prepared in one spring
 * has its place beside what is looked for every week.
 */
async function getWords(): Promise<DayTallies> {
    const { columns } = await queryColumnar(`
        WITH searches AS (
            SELECT date, list_distinct(regexp_split_to_array(lower(label), '[^\\p{L}\\p{N}]+')) AS words
            FROM google_activity
            WHERE ${SEARCHES} AND action = 'searched' AND label IS NOT NULL
        ),
        words AS (
            SELECT date, word, COUNT(*) AS n
            FROM (SELECT date, unnest(words) AS word FROM searches)
            WHERE length(word) >= 3
              AND NOT regexp_full_match(word, '\\p{N}+')
              AND word NOT IN (${FILLER_WORDS.map((word) => `'${word}'`).join(', ')})
            GROUP BY date, word
        ),
        best AS (
            SELECT word, MAX(n) AS n
            FROM (SELECT word, SUM(n) AS n FROM words GROUP BY word, date_trunc('month', date))
            GROUP BY word
            ORDER BY n DESC, word
            LIMIT ${WORDS}
        )
        SELECT ${DAY_SQL} AS day, word AS name, CAST(words.n AS DOUBLE) AS value
        FROM words
        JOIN best USING (word)
        ORDER BY day, word
    `);
    return numbered(columns);
}

/** The city each day began in, a night each; the days without one left out. */
function cityTallies(days: PositionDay[]): DayTallies {
    const named = days.filter((day) => day.city !== null);
    return numbered({
        day: named.map(({ date }) => dayMs(date) / DAY_MS),
        name: named.map(({ city }) => city),
        value: named.map(() => 1),
    });
}

/**
 * Where the reader was, at most once every ten minutes: what the timelapse's
 * map draws, for a history that can hold a position a second.
 */
export async function getTimelapsePath(): Promise<PathRows> {
    const { columns } = await queryColumnar(`
        SELECT
            CAST(epoch(MIN(timestamp)) / 86400.0 AS DOUBLE) AS time,
            CAST(arg_min(lon, timestamp) AS DOUBLE) AS lon,
            CAST(arg_min(lat, timestamp) AS DOUBLE) AS lat
        FROM positions
        WHERE ${PLACED_SQL}
        GROUP BY CAST(floor(epoch(timestamp) / 600) AS BIGINT)
        ORDER BY time
    `);
    return columns as unknown as PathRows;
}

/**
 * Each day's heart rate at rest: its calmest quarter-hour, as the calendar
 * reads it off an open day (`restingBpm`).
 */
async function getRestingRates(): Promise<DayAmount[]> {
    return query<DayAmount>(`
        SELECT CAST(date AS VARCHAR) AS date, MIN(bpm) AS value
        FROM (
            SELECT date, CAST(AVG(value) AS DOUBLE) AS bpm
            FROM health_readings
            WHERE metric = '${HEART_RATE}'
            GROUP BY date, ${QUARTER_SQL}
        )
        GROUP BY date
        ORDER BY date
    `);
}
