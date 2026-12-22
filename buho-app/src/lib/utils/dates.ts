/**
 * Dates and times, read and written one way across the app.
 *
 * The tables hold what the clock said where a record was made, with no zone:
 * `YYYY-MM-DD HH:MM:SS`, and `YYYY-MM-DD` for its day. They are digits, not
 * instants, so they are counted and put into words on UTC throughout: no zone
 * of the browser's and no change of clocks can move them. Only
 * {@link localTimestamp} and {@link localDate} read the browser's own clock,
 * for the exports that give an instant and nothing about where it was.
 */

export const DAY_MS = 86_400_000;

export const pad = (n: number): string => String(n).padStart(2, '0');

/* --- days, counted ------------------------------------------------------------ */

/** The UTC midnight a `YYYY-MM-DD` day (or a timestamp's day) starts at. */
export const dayMs = (day: string): number => Date.parse(`${day.slice(0, 10)}T00:00:00Z`);

/** The day of a UTC instant, the way DuckDB's `epoch(date)` counts them. */
export const isoDay = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

/** `day` moved by `delta` days. */
export const shiftDay = (day: string, delta: number): string => isoDay(dayMs(day) + delta * DAY_MS);

/** Days from the first to the last, both counted. */
export const daysBetween = (first: string, last: string): number =>
    Math.round((dayMs(last) - dayMs(first)) / DAY_MS) + 1;

/* --- an instant, as the clock showed it ------------------------------------------ */

/** The clock's reading at a UTC instant, `offsetMinutes` ahead of it. */
export const wallClock = (instantMs: number, offsetMinutes: number): string =>
    new Date(instantMs + offsetMinutes * 60_000).toISOString().slice(0, 19).replace('T', ' ');

/** The day part of {@link wallClock}, for a table's `date` column. */
export const wallClockDate = (instantMs: number, offsetMinutes: number): string =>
    isoDay(instantMs + offsetMinutes * 60_000);

/**
 * The day on the browser's clock. `Date`'s local getters resolve the offset in
 * force on that day, changes of clocks included.
 */
export const localDate = (at: Date): string =>
    `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`;

/** The day and the time on the browser's clock. */
export const localTimestamp = (at: Date): string =>
    `${localDate(at)} ${pad(at.getHours())}:${pad(at.getMinutes())}:${pad(at.getSeconds())}`;

/* --- a time of day ------------------------------------------------------------- */

/** A minute of the day on a clock: "07:30". The end of the day reads 24:00. */
export function clock(minute: number): string {
    const whole = Math.max(0, Math.min(1440, Math.floor(minute)));
    return `${pad(Math.floor(whole / 60))}:${pad(whole % 60)}`;
}

/** An hour of the day on a clock: "07:00". */
export const hourLabel = (hour: number): string => `${pad(hour)}:00`;

/* --- in words, as the reader's locale writes them ------------------------------------ */

function inWords(ms: number, fallback: string, options: Intl.DateTimeFormatOptions): string {
    if (Number.isNaN(ms)) return fallback;
    return new Date(ms).toLocaleString(undefined, { ...options, timeZone: 'UTC' });
}

const stampMs = (at: string) => Date.parse(`${at.replace(' ', 'T')}Z`);

/** "14 July 2023". */
export const formatDay = (day: string): string =>
    inWords(dayMs(day), day, { day: 'numeric', month: 'long', year: 'numeric' });

/** "14 Jul 2023". */
export const formatShortDay = (day: string): string =>
    inWords(dayMs(day), day, { day: 'numeric', month: 'short', year: 'numeric' });

/** "14 Jul". */
export const formatDayMonth = (day: string): string =>
    inWords(dayMs(day), day, { day: 'numeric', month: 'short' });

/** "Fri 14 Jul". */
export const formatWeekday = (day: string): string =>
    inWords(dayMs(day), day, { weekday: 'short', day: 'numeric', month: 'short' });

/** "Friday 14 July 2023". */
export const formatFullDay = (day: string): string =>
    inWords(dayMs(day), day, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

/** "Jul 2023". */
export const formatMonth = (day: string): string =>
    inWords(dayMs(day), day, { month: 'short', year: 'numeric' });

/** Several months of one year, by a day in the first and one in the last: "Jul – Sep 2023". */
export const formatMonths = (first: string, last: string): string =>
    `${monthName(new Date(dayMs(first)).getUTCMonth())} – ${formatMonth(last)}`;

/** A stored time: "14 July 2023, 18:42". */
export const formatMoment = (at: string): string =>
    inWords(stampMs(at), at, {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
    });

/** A stored time in figures, seconds included: "14/07/2023, 18:42:05". */
export const formatAt = (at: string): string => inWords(stampMs(at), at, {});

/** Its time of day alone: "18:42". */
export const formatClock = (at: string): string =>
    inWords(stampMs(at), '', { hour: '2-digit', minute: '2-digit' });

/** A month's short name, 0 for January. */
export const monthName = (month: number): string =>
    inWords(Date.UTC(2000, month, 1), '', { month: 'short' });

/** A weekday's short name, 0 for Monday: the 1st of January 2024 was one. */
export const weekdayName = (weekday: number): string =>
    inWords(Date.UTC(2024, 0, 1 + weekday), '', { weekday: 'short' });
