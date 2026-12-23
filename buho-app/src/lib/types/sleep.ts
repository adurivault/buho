/**
 * What a stretch of a night was spent in.
 *
 * `asleep` is for whoever recorded the sleep and not its stages. `in_bed` is not
 * sleep at all: a phone on its own knows when it was put down for the night, and
 * nothing of what followed.
 */
export type SleepStage = 'deep' | 'light' | 'rem' | 'asleep' | 'awake' | 'in_bed';

/** From the deepest sleep to none, the order they are stacked and listed in. */
export const SLEEP_STAGES: { id: SleepStage; label: string }[] = [
    { id: 'deep', label: 'Deep' },
    { id: 'light', label: 'Light' },
    { id: 'rem', label: 'REM' },
    { id: 'asleep', label: 'Asleep' },
    { id: 'awake', label: 'Awake' },
    { id: 'in_bed', label: 'In bed' },
];

/**
 * One uninterrupted stretch of a night, in local wall-clock time. A night is as
 * many of them as its recorder told apart: a dozen changes of stage from Apple
 * Health, a single one from Garmin's export, which says when you slept and not
 * when each stage came.
 */
export interface SleepStretch {
    /** The export it came from, as a catalog id. */
    source: string;
    timestamp: string;
    date: string;
    endTimestamp: string;
    stage: SleepStage;
    /** When the night it belongs to started: the same on all its stretches. */
    night: string;
    /** Minutes of it spent asleep. */
    sleptMinutes: number;
}

/** One night of one recorder, before its instants are turned into local time. */
export interface SleepSpan {
    startMs: number;
    endMs: number;
    stage: SleepStage;
}
