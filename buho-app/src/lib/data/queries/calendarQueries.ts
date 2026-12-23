/**
 * The calendar's reads: what each module recorded, year by year, day by day,
 * and across one day quarter-hour by quarter-hour.
 *
 * One rule places every record on a day: the calendar day, midnight to
 * midnight, of its own stored wall-clock time. That is the `date` column every
 * table carries and every module page counts by, so a day here is the same day
 * there. Positions are read from the positions themselves rather than from
 * `position_days`, whose days run 04:00 to 04:00.
 *
 * Every read takes `loaded` — `dataStore.loaded` — and leaves a module that is
 * not loaded alone: no SQL is sent for it, and it comes back null.
 *
 * The totals say how much each service was used, not how much of a life it
 * saw: a year of listening is the minutes the exports logged, a year of health
 * the days the watch recorded a heart rate or a night on.
 */
import { DATA_MODULES, type ModuleId } from '#lib/data/modules.ts';
import type { HealthMetric } from '#lib/types/health.ts';
import type { ColorStop } from '#lib/visualizations/signalGrid.ts';
import { rampFor } from '#lib/visualizations/healthRamp.ts';
import type { YearSummary } from '#lib/calendar/years.ts';
import type { HealthZones, PositionDay, YearData } from '#lib/calendar/yearData.ts';
import type { QuarterCell } from '#lib/calendar/clock.ts';
import { dayBeats, zoneDays } from '#lib/calendar/zones.ts';
import {
    dayKm,
    listeningSessions,
    messagesByConversation,
    speedBins,
    quarterSeries,
    type ActivityEvent,
    type DayTimeline,
    type MessageTick,
    type PhotoEvent,
    type PlaySpan,
    type PositionRow,
    type QuarterValue,
    type ViewingSpan,
} from '#lib/calendar/timeline.ts';
import { query } from '../db';
import { measureConditions, measureSql, type Measure } from '../sql/measure';
import {
    isIsoDate,
    slotsWithin,
    tableWithin,
    WATCHED_STRETCHES_SQL,
    whereClause,
    type DateRange,
    type DayAmount,
} from './common';
import { getHealthMetrics, getHealthSlots, SLOT_MINUTES } from './healthQueries';
import { getDaySleep, getNights, getSleepQuarters } from './sleepQueries';

/** Which modules hold data — `dataStore.loaded`. */
export type LoadedModules = Record<ModuleId, boolean>;

export const HEART_RATE: HealthMetric = 'heart_rate';

/** Kilometres over a group of position rows: the moving legs' lengths. */
export const KM_SQL = `COALESCE(SUM(distance_meters) FILTER (WHERE segment_type = 'moving'), 0) / 1000.0`;

/** The position rows every positions view reads — the ones that have a place. */
export const PLACED_SQL = 'lat IS NOT NULL AND lon IS NOT NULL';

/** Minutes since the day's midnight of a row's `timestamp`, on a table whose `date` is its day. */
const MINUTE_OF_DAY_SQL = 'CAST((epoch(timestamp) - epoch(date)) / 60.0 AS DOUBLE)';

/** The wall-clock quarter-hour of a row's `timestamp`, 0–95. */
export const QUARTER_SQL =
    'CAST(FLOOR((hour(timestamp) * 60 + minute(timestamp)) / 15) AS INTEGER)';

// ---------------------------------------------------------------------------
// Years
// ---------------------------------------------------------------------------

/** Minutes watched, over any grouping of viewings. */
export const WATCHED_MINUTES_SQL = 'CAST(COALESCE(SUM(seconds_watched), 0) / 60 AS DOUBLE)';

interface YearTotal {
    from: string;
    total: string;
    where?: string;
}

/** What a module's year adds up to, and where it reads it from. */
function yearTotal(module: ModuleId, measure: Measure): YearTotal {
    switch (module) {
        case 'listening':
            return { from: 'plays', total: `COALESCE(${measureSql(measure)}, 0)` };
        case 'watching':
            return { from: 'viewings', total: WATCHED_MINUTES_SQL };
        case 'positions':
            return { from: 'positions', total: KM_SQL, where: PLACED_SQL };
        case 'messages':
            return { from: 'messages', total: 'COUNT(*)' };
        case 'activity':
            return { from: 'google_activity', total: 'COUNT(*)' };
        case 'steps':
            return { from: 'steps', total: 'COALESCE(SUM(steps), 0)' };
        case 'health':
            return {
                from: `(
                    SELECT date FROM health_readings WHERE metric = '${HEART_RATE}'
                    UNION ALL
                    SELECT DATE(end_timestamp) AS date FROM sleep
                )`,
                total: 'COUNT(DISTINCT date)',
            };
        case 'photos':
            return { from: 'photos', total: 'COUNT(*)' };
    }
}

/**
 * Every year of every loaded module: its total and the first and last day it
 * recorded anything on, which is what lets the picker say "from 10 Mar".
 *
 * Totals are in each module's own unit: minutes listened (plays, under the
 * plays measure), minutes watched, kilometres travelled, messages sent and received, Google
 * activity entries, steps, and days with a heart-rate reading or a night.
 *
 * @param measure what listening counts — `listeningMeasure.measure`.
 */
export async function getYearSummaries(
    loaded: LoadedModules,
    measure: Measure = 'minutes'
): Promise<YearSummary[]> {
    const summaries: YearSummary[] = [];

    for (const { id: module } of DATA_MODULES) {
        if (!loaded[module]) continue;
        const { from, total, where } = yearTotal(module, measure);
        const sql = `
            SELECT
                CAST(YEAR(date) AS INTEGER) AS year,
                CAST(${total} AS DOUBLE) AS total,
                CAST(MIN(date) AS VARCHAR) AS first_day,
                CAST(MAX(date) AS VARCHAR) AS last_day
            FROM ${from}
            ${where ? `WHERE ${where}` : ''}
            GROUP BY 1
            ORDER BY 1
        `;

        const rows = await query<Omit<YearSummary, 'module'>>(sql);
        summaries.push(...rows.map((row) => ({ module, ...row })));
    }

    return summaries;
}

// ---------------------------------------------------------------------------
// One year, day by day
// ---------------------------------------------------------------------------

export interface YearDataOptions {
    /** What listening counts — `listeningMeasure.measure`. */
    measure?: Measure;
    /**
     * The heart-rate ramp, when the caller already holds it (see
     * {@link getHeartRateStops}). It depends on the whole history, not on the
     * year, so a page switching years need not recompute it every time.
     */
    heartRateStops?: ColorStop[] | null;
}

/**
 * The health explorer's ramp for heart rate, from the whole history — the
 * stops the calendar cuts its zones at. Empty when there is no heart rate.
 */
export async function getHeartRateStops(): Promise<ColorStop[]> {
    const summary = (await getHealthMetrics()).find((s) => s.metric === HEART_RATE);
    return summary ? rampFor(summary) : [];
}

/**
 * One year of every loaded module, a day per entry, only the days it recorded
 * something on. What the lanes, the week calendar and the parallel coordinates
 * draw; `dailyFigures` and `buildYearDays` rank it.
 */
export async function getYearData(
    year: number,
    loaded: LoadedModules,
    options: YearDataOptions = {}
): Promise<YearData> {
    const data: YearData = {
        year,
        listening: null,
        watching: null,
        positions: null,
        messages: null,
        activity: null,
        steps: null,
        health: null,
        nights: null,
        photos: null,
    };
    if (!Number.isInteger(year) || year < 1000 || year > 9999) return data;
    const range = { startDate: `${year}-01-01`, endDate: `${year}-12-31` };

    if (loaded.listening) {
        const measure = options.measure ?? 'minutes';
        data.listening = await getDailyCounts(
            'plays',
            measureSql(measure),
            range,
            measureConditions(measure)
        );
    }
    if (loaded.watching) {
        data.watching = await getDailyCounts('viewings', WATCHED_MINUTES_SQL, range);
    }
    if (loaded.positions) data.positions = await getPositionDays(range);
    if (loaded.messages) data.messages = await getDailyCounts('messages', 'COUNT(*)', range);
    if (loaded.activity) {
        data.activity = await getDailyCounts('google_activity', 'COUNT(*)', range);
    }
    if (loaded.steps) data.steps = await getDailyCounts('steps', 'SUM(steps)', range);
    if (loaded.health) {
        data.health = await getHeartRateZones(range, options.heartRateStops);
        data.nights = await getNights(range);
    }
    if (loaded.photos) data.photos = await getDailyCounts('photos', 'COUNT(*)', range);
    return data;
}

/** One figure a day from one table, for the days in `range` that have rows; every day without one. */
export async function getDailyCounts(
    table: 'plays' | 'viewings' | 'messages' | 'google_activity' | 'steps' | 'photos',
    figure: string,
    range?: DateRange,
    conditions: string[] = []
): Promise<DayAmount[]> {
    return query<DayAmount>(`
        SELECT CAST(${table}.date AS VARCHAR) AS date, ${figure} AS value
        FROM ${tableWithin(table, range)}
        ${whereClause(conditions)}
        GROUP BY ${table}.date
        ORDER BY ${table}.date
    `);
}

/**
 * The hour the night before a day starts: the last located position between
 * then and 04:00 says where the night was spent. With none — the recorder was
 * off — the day's first located position says where it began instead.
 */
const NIGHT_FROM_HOUR = 16;

/**
 * Kilometres a day, and the town each day began in.
 *
 * The town is the one nearest to where you were at 04:00 — the last located
 * position of the night before it (see {@link NIGHT_FROM_HOUR}), or else the
 * day's first — as zone attribution named it from the coordinates alone. It needs no
 * place a recorder labelled, so a watch's tracks name their towns as a phone's
 * history does. Null until attribution has run.
 */
export async function getPositionDays(range: DateRange): Promise<PositionDay[]> {
    const sql = `
        WITH km AS (
            SELECT date, ${KM_SQL} AS km
            FROM positions
            WHERE date BETWEEN CAST($1 AS DATE) AND CAST($2 AS DATE) AND ${PLACED_SQL}
            GROUP BY date
        ),
        located AS (
            SELECT timestamp, nearest_city
            FROM positions
            WHERE nearest_city IS NOT NULL
              AND timestamp >= CAST($1 AS DATE) - INTERVAL 1 DAY
              AND timestamp < CAST($2 AS DATE) + INTERVAL 1 DAY
        ),
        -- The night before each day: from ${NIGHT_FROM_HOUR}:00 the evening before to 04:00,
        -- shifted onto the day it leads into.
        night AS (
            SELECT
                CAST(timestamp + INTERVAL ${24 - NIGHT_FROM_HOUR} HOUR AS DATE) AS date,
                arg_max(nearest_city, timestamp) AS city
            FROM located
            WHERE hour(timestamp) >= ${NIGHT_FROM_HOUR} OR hour(timestamp) < 4
            GROUP BY 1
        ),
        morning AS (
            SELECT CAST(timestamp AS DATE) AS date, arg_min(nearest_city, timestamp) AS city
            FROM located
            GROUP BY 1
        )
        SELECT
            CAST(km.date AS VARCHAR) AS date,
            CAST(km.km AS DOUBLE) AS km,
            COALESCE(night.city, morning.city) AS city
        FROM km
        LEFT JOIN night ON night.date = km.date
        LEFT JOIN morning ON morning.date = km.date
        ORDER BY km.date
    `;

    return query<PositionDay>(sql, [range.startDate, range.endDate]);
}

/**
 * Minutes a day in each heart-rate band, cut where the health explorer cuts
 * them (see `zoneDays`).
 */
async function getHeartRateZones(
    range: DateRange,
    known: ColorStop[] | null | undefined
): Promise<HealthZones> {
    const stops = known ?? (await getHeartRateStops());
    if (stops.length === 0) return { stops, days: [], beats: [] };
    const slots = await getHealthSlots(HEART_RATE, range);
    return {
        stops,
        days: zoneDays(slots, stops, SLOT_MINUTES),
        beats: dayBeats(slots, SLOT_MINUTES),
    };
}

// ---------------------------------------------------------------------------
// One year, quarter-hour by quarter-hour
// ---------------------------------------------------------------------------

/**
 * Fewer steps than this in a quarter-hour is moving about a room, not
 * walking: a watch counts a few nearly every quarter-hour of the waking day.
 */
const WALKING_STEPS = 100;

/**
 * What each module counts per quarter-hour, and the least that makes a
 * quarter-hour count — anything at all, unless said otherwise.
 */
const PER_QUARTER: Partial<
    Record<ModuleId, { from: string; value: string; where?: string; least?: number }>
> = {
    listening: { from: 'plays', value: 'COUNT(*)' },
    watching: { from: slotsWithin(WATCHED_STRETCHES_SQL, 15), value: 'SUM(lasted)' },
    positions: { from: 'positions', value: KM_SQL, where: PLACED_SQL },
    messages: { from: 'messages', value: 'COUNT(*)' },
    activity: { from: 'google_activity', value: 'COUNT(*)' },
    steps: { from: 'steps', value: 'COALESCE(SUM(steps), 0)', least: WALKING_STEPS },
    health: { from: 'health_readings', value: 'AVG(value)', where: `metric = '${HEART_RATE}'` },
    photos: { from: 'photos', value: 'COUNT(*)' },
};

/**
 * Every loaded module quarter-hour by quarter-hour across the year — plays,
 * minutes watched, kilometres, messages, entries, steps — for the year's clock. Only the
 * quarter-hours something happened in — for steps, the ones you walked in
 * (see {@link WALKING_STEPS}) — each record in the one its timestamp falls in,
 * as on the day's tracks. Health comes as each quarter-hour's average heart
 * rate, which the clock paints on its own, never among the rest: a watch
 * reads the heart all the time it is worn, which says nothing of what the
 * time held.
 */
export async function getYearQuarters(
    year: number,
    loaded: LoadedModules
): Promise<Partial<Record<ModuleId, QuarterCell[]>>> {
    const quarters: Partial<Record<ModuleId, QuarterCell[]>> = {};
    if (!Number.isInteger(year) || year < 1000 || year > 9999) return quarters;
    for (const { id } of DATA_MODULES) {
        const spec = PER_QUARTER[id];
        if (!spec || !loaded[id]) continue;
        const sql = `
            SELECT
                CAST(date AS VARCHAR) AS date,
                ${QUARTER_SQL} AS quarter,
                CAST(${spec.value} AS DOUBLE) AS value
            FROM ${spec.from}
            WHERE date BETWEEN CAST($1 AS DATE) AND CAST($2 AS DATE)${spec.where ? ` AND ${spec.where}` : ''}
            GROUP BY 1, 2
            HAVING ${spec.least ? `${spec.value} >= ${spec.least}` : `${spec.value} > 0`}
            ORDER BY 1, 2
        `;
        quarters[id] = await query<QuarterCell>(sql, [`${year}-01-01`, `${year}-12-31`]);
    }
    return quarters;
}

/** The year's nights on the same clock: the stage each quarter-hour opens in. */
export async function getYearSleep(year: number, loaded: LoadedModules): Promise<QuarterCell[]> {
    if (!loaded.health || !Number.isInteger(year) || year < 1000 || year > 9999) return [];
    return getSleepQuarters({ startDate: `${year}-01-01`, endDate: `${year}-12-31` });
}

// ---------------------------------------------------------------------------
// One day
// ---------------------------------------------------------------------------

export interface DayTimelineOptions {
    /** As in {@link YearDataOptions}: the heart-rate ramp, when already held. */
    heartRateStops?: ColorStop[] | null;
}

/**
 * Everything every loaded module recorded on one day, as tracks on its clock.
 *
 * @param date 'YYYY-MM-DD'; anything else comes back with every track empty.
 */
export async function getDayTimeline(
    date: string,
    loaded: LoadedModules,
    options: DayTimelineOptions = {}
): Promise<DayTimeline> {
    const timeline: DayTimeline = {
        date,
        positions: null,
        listening: null,
        watching: null,
        messages: null,
        activity: null,
        photos: null,
        steps: null,
        heartRate: null,
        sleep: null,
    };
    if (!isIsoDate(date)) return timeline;

    if (loaded.positions) {
        const rows = await query<PositionRow>(POSITION_ROWS_SQL, [date]);
        timeline.positions = { bins: speedBins(rows), km: dayKm(rows), points: rows };
    }
    if (loaded.listening) {
        const plays = await query<PlaySpan>(PLAYS_SQL, [date]);
        timeline.listening = { plays, sessions: listeningSessions(plays) };
    }
    if (loaded.watching) {
        timeline.watching = await query<ViewingSpan>(VIEWINGS_SQL, [date]);
    }
    if (loaded.messages) {
        timeline.messages = messagesByConversation(await query<MessageTick>(MESSAGES_SQL, [date]));
    }
    if (loaded.activity) {
        timeline.activity = await query<ActivityEvent>(ACTIVITY_SQL, [date]);
    }
    if (loaded.photos) {
        timeline.photos = await query<PhotoEvent>(PHOTOS_SQL, [date]);
    }
    if (loaded.steps) {
        timeline.steps = quarterSeries(await query<QuarterValue>(STEPS_SQL, [date]));
    }
    if (loaded.health) {
        timeline.heartRate = {
            quarters: quarterSeries(await query<QuarterValue>(HEART_RATE_SQL, [date])),
            stops: options.heartRateStops ?? (await getHeartRateStops()),
        };
        timeline.sleep = await getDaySleep(date);
    }
    return timeline;
}

/**
 * How far back a stay may have begun and still reach into the day.
 *
 * The overlap itself is a test on `end_timestamp`, which the engine cannot
 * skip whole blocks of rows with; a bound on `timestamp` it can, so the read
 * covers a month of positions rather than the whole history before the day. A
 * single stay longer than that, with not one recorded movement, is not drawn.
 */
const STAY_LOOKBACK_DAYS = 31;

/**
 * Every position that touches the day — a stay begun the night before
 * included, with a start before midnight that `speedBins` clips — read from
 * what every recorder writes: times, coordinates and distance.
 *
 * Moving rows without a distance are left out: on a phone those are the
 * activities Timeline inferred, laid over the path that actually carries the
 * kilometres, and on a watch the closing fix of a track. Moving legs come back
 * one row per minute, so an hour's run recorded every second crosses as 60 rows
 * rather than 3,600; stays come back as they are.
 */
const POSITION_ROWS_SQL = `
    WITH s AS (
        SELECT *
        FROM positions
        WHERE timestamp < CAST($1 AS DATE) + INTERVAL 1 DAY
          AND timestamp >= CAST($1 AS DATE) - INTERVAL ${STAY_LOOKBACK_DAYS} DAY
          AND COALESCE(end_timestamp, timestamp) >= CAST($1 AS DATE)
          AND ${PLACED_SQL}
          AND NOT (segment_type = 'moving' AND distance_meters IS NULL)
    ),
    legs AS (
        SELECT
            MIN(timestamp) AS started,
            MAX(COALESCE(end_timestamp, timestamp)) AS ended,
            segment_type = 'stationary' AS stationary,
            AVG(lat) AS lat,
            AVG(lon) AS lon,
            mode(nearest_city) AS city,
            SUM(COALESCE(distance_meters, 0)) AS meters
        FROM s
        GROUP BY
            CASE WHEN segment_type = 'stationary' THEN timestamp
                 ELSE date_trunc('minute', timestamp) END,
            segment_type = 'stationary'
    )
    SELECT
        CAST((epoch(started) - epoch(CAST($1 AS DATE))) / 60.0 AS DOUBLE) AS start,
        CAST((epoch(ended) - epoch(CAST($1 AS DATE))) / 60.0 AS DOUBLE) AS "end",
        stationary,
        CAST(lat AS DOUBLE) AS lat,
        CAST(lon AS DOUBLE) AS lon,
        city,
        CAST(meters AS DOUBLE) AS meters
    FROM legs
    ORDER BY started
`;

const PLAYS_SQL = `
    SELECT
        ${MINUTE_OF_DAY_SQL} AS start,
        ms_played / 60000.0 AS minutes,
        track_name AS track,
        artist_name AS artist
    FROM plays
    WHERE date = CAST($1 AS DATE)
    ORDER BY timestamp
`;

const VIEWINGS_SQL = `
    SELECT
        ${MINUTE_OF_DAY_SQL} AS start,
        seconds_watched / 60.0 AS minutes,
        show_title AS "show",
        CONCAT_WS(' · ', season, episode) AS episode
    FROM viewings
    WHERE date = CAST($1 AS DATE)
    ORDER BY timestamp
`;

/**
 * How much of each message the day's read takes: enough for the start the
 * tooltip quotes, not a whole conversation's text crossing over per hover.
 */
const MESSAGE_PREVIEW_LENGTH = 120;

const MESSAGES_SQL = `
    SELECT
        network || ':' || thread AS conversation,
        COALESCE(contact, thread) AS contact,
        sender,
        CASE
            WHEN COALESCE(text, '') <> '' THEN left(text, ${MESSAGE_PREVIEW_LENGTH})
            ELSE '(' || COALESCE(NULLIF(media_kind, 'none'), msg_type, 'message') || ')'
        END AS text,
        ${MINUTE_OF_DAY_SQL} AS minute,
        direction = 'sent' AS sent
    FROM messages
    WHERE date = CAST($1 AS DATE)
    ORDER BY timestamp
`;

const ACTIVITY_SQL = `
    SELECT ${MINUTE_OF_DAY_SQL} AS minute, service, action, label
    FROM google_activity
    WHERE date = CAST($1 AS DATE)
    ORDER BY timestamp
`;

const PHOTOS_SQL = `
    SELECT ${MINUTE_OF_DAY_SQL} AS minute, kind, subtype, COALESCE(filename, '') AS filename, uuid
    FROM photos
    WHERE date = CAST($1 AS DATE)
    ORDER BY timestamp
`;

const STEPS_SQL = `
    SELECT ${QUARTER_SQL} AS quarter, CAST(SUM(steps) AS DOUBLE) AS value
    FROM steps
    WHERE date = CAST($1 AS DATE)
    GROUP BY 1
    ORDER BY 1
`;

const HEART_RATE_SQL = `
    SELECT ${QUARTER_SQL} AS quarter, CAST(AVG(value) AS DOUBLE) AS value
    FROM health_readings
    WHERE metric = '${HEART_RATE}' AND date = CAST($1 AS DATE)
    GROUP BY 1
    ORDER BY 1
`;
