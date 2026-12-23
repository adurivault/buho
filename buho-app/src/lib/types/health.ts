/**
 * What a watch measures besides steps.
 *
 * Exploratory: one row per reading, one long table, no per-metric columns. What
 * is worth keeping is not settled yet, and a metric added here costs no schema.
 */
export type HealthMetric = 'heart_rate' | 'stress' | 'respiration' | 'hrv_sdnn' | 'hrv_rmssd';

/**
 * In reading order, which is not volume order: heart rate is the signal anyone
 * opens the page for, and stress is the one Garmin derived rather than measured.
 */
export const HEALTH_METRICS: { id: HealthMetric; label: string; unit: string }[] = [
    { id: 'heart_rate', label: 'Heart rate', unit: 'bpm' },
    { id: 'respiration', label: 'Respiration', unit: 'br/min' },
    { id: 'stress', label: 'Stress', unit: '' },
    // How uneven the time between two beats is. The two are not the same figure:
    // Apple gives the spread of those times, Garmin how much each differs from the
    // one before, and one cannot be turned into the other.
    { id: 'hrv_sdnn', label: 'Heart rate variability (SDNN)', unit: 'ms' },
    { id: 'hrv_rmssd', label: 'Heart rate variability (RMSSD)', unit: 'ms' },
];

export interface HealthReading {
    /** The export it came from, as a catalog id. */
    source: string;
    /** Local wall-clock "YYYY-MM-DD HH:MM:SS". */
    timestamp: string;
    date: string;
    metric: HealthMetric;
    value: number;
}
