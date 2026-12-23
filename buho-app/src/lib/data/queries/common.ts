import { query, validateIdentifier } from '../db';

export interface DateRange {
    startDate: string | null;
    endDate: string | null;
}

/** One day, and how much of something it holds. */
export interface DayAmount {
    /** `YYYY-MM-DD`. */
    date: string;
    value: number;
}

/** One weekday and hour, and what was counted in it. */
export interface WeekHourCell {
    /** 0 is Sunday, as DuckDB's DAYOFWEEK counts. */
    dow: number;
    /** 0–23. */
    hour: number;
    value: number;
}

export interface ListeningDateBounds {
    minDate: string | null;
    maxDate: string | null;
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isIsoDate(value: string | null): value is string {
    return Boolean(value && ISO_DATE_RE.test(value));
}

function getDateFilterCondition(
    dateRange: DateRange | undefined,
    column: string = 'timestamp'
): string {
    if (!dateRange) return '';
    const { startDate, endDate } = dateRange;
    if (!isIsoDate(startDate) || !isIsoDate(endDate)) return '';
    // Filter on the pre-truncated `date` column rather than wrapping the column in DATE().
    // `plays` already stores a DATE column alongside the timestamp, so DuckDB can
    // compare it directly instead of evaluating DATE() once per row on every query.
    const dateColumn = column.replace(/timestamp$/, 'date');
    return `${dateColumn} BETWEEN DATE '${startDate}' AND DATE '${endDate}'`;
}

/**
 * A table, or only its rows in a range of days, to put after FROM or JOIN: the
 * guides read every one of their queries through it, so a window narrows the
 * rows before anything else happens to them. The table keeps its name, or
 * takes `alias`.
 */
export function tableWithin(table: string, dateRange?: DateRange, alias = table): string {
    validateIdentifier(table, 'table');
    validateIdentifier(alias, 'alias');
    const condition = getDateFilterCondition(dateRange, 'date');
    if (!condition) return alias === table ? table : `${table} AS ${alias}`;
    return `(SELECT * FROM ${table} WHERE ${condition}) AS ${alias}`;
}

/**
 * How long stretches of time lasted within each slot of the clock, `minutes`
 * long: a row per stretch and slot it ran through, with the slot's start as
 * `timestamp`, its `date`, and the `lasted` minutes. To put after FROM.
 *
 * @param stretches selects each stretch's `opens` and `closes`.
 */
export const slotsWithin = (stretches: string, minutes: number): string => `(
    SELECT
        timestamp,
        DATE(timestamp) AS date,
        (epoch(LEAST(closes, timestamp + INTERVAL ${minutes} MINUTE))
            - epoch(GREATEST(opens, timestamp))) / 60 AS lasted
    FROM (
        SELECT
            opens,
            closes,
            UNNEST(generate_series(
                time_bucket(INTERVAL ${minutes} MINUTE, opens),
                closes - INTERVAL 1 SECOND,
                INTERVAL ${minutes} MINUTE
            )) AS timestamp
        FROM (${stretches})
        WHERE closes > opens
    )
)`;

/** What was watched, as stretches for {@link slotsWithin}. */
export const WATCHED_STRETCHES_SQL = `
    SELECT timestamp AS opens, timestamp + to_seconds(seconds_watched) AS closes FROM viewings`;

export function whereClause(
    baseConditions: string[],
    dateColumn?: string,
    dateRange?: DateRange
): string {
    const conditions = [...baseConditions];
    if (dateColumn) {
        const filterCondition = getDateFilterCondition(dateRange, dateColumn);
        if (filterCondition) conditions.push(filterCondition);
    }
    return conditions.length > 0 ? `WHERE ${conditions.join('\n          AND ')}` : '';
}

export async function getListeningDateBounds(): Promise<ListeningDateBounds> {
    const [bounds] = await query<ListeningDateBounds>(`
        SELECT CAST(MIN(date) AS VARCHAR) AS min_date, CAST(MAX(date) AS VARCHAR) AS max_date
        FROM plays
    `);
    return bounds;
}
