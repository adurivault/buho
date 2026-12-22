import { EXPLORER_POINT_SQL, type ExplorerPoint } from './points';
import { query, tableExists } from '#lib/data/db/index.ts';

// ---------------------------------------------------------------------------
// Explorer base points
// ---------------------------------------------------------------------------

/**
 * Cadence bands, in steps per active minute. The boundaries are gait, not
 * arithmetic: below 60 is shuffling around a room, 100–140 is walking with
 * somewhere to be, and 160+ is running.
 *
 * The bands are the one description of pace shared by the pie (which filters on
 * the label) and the distribution panel (which filters on the numbers), so both
 * read them from here rather than restating the boundaries.
 */
export interface CadenceBand {
    label: string;
    /** Inclusive lower bound, in steps per minute. */
    min: number;
    /** Exclusive upper bound; Infinity on the open-ended top band. */
    max: number;
}

export const CADENCE_BANDS: CadenceBand[] = [
    { label: '< 60', min: 0, max: 60 },
    { label: '60–100', min: 60, max: 100 },
    { label: '100–140', min: 100, max: 140 },
    { label: '140–160', min: 140, max: 160 },
    { label: '160–180', min: 160, max: 180 },
    { label: '180+', min: 180, max: Infinity },
];

const CADENCE_BUCKET_SQL = `
    CASE
        WHEN cadence_spm IS NULL THEN 'Unknown'
        ${CADENCE_BANDS.filter((b) => Number.isFinite(b.max))
            .map((b) => `WHEN cadence_spm < ${b.max} THEN '${b.label}'`)
            .join('\n        ')}
        ELSE '${CADENCE_BANDS[CADENCE_BANDS.length - 1].label}'
    END
`;

/**
 * How hard the watch judged the window. The raw 0–7 scale means nothing on a
 * pie, so it collapses to the three bands the device itself acts on.
 */
const INTENSITY_BUCKET_SQL = `
    CASE
        WHEN intensity IS NULL THEN 'Unknown'
        WHEN intensity <= 1 THEN 'Sedentary'
        WHEN intensity <= 4 THEN 'Moderate'
        ELSE 'Vigorous'
    END
`;

/**
 * Gait bands, for the pies. Walking speed in km/h: under 4 is a stroll, 5 and
 * up is walking somewhere late. Step length in cm, around a typical 70.
 */
const SPEED_BANDS: CadenceBand[] = [
    { label: '< 4', min: 0, max: 4 },
    { label: '4–4.5', min: 4, max: 4.5 },
    { label: '4.5–5', min: 4.5, max: 5 },
    { label: '5–5.5', min: 5, max: 5.5 },
    { label: '5.5+', min: 5.5, max: Infinity },
];

const STRIDE_BANDS: CadenceBand[] = [
    { label: '< 60', min: 0, max: 60 },
    { label: '60–70', min: 60, max: 70 },
    { label: '70–80', min: 70, max: 80 },
    { label: '80+', min: 80, max: Infinity },
];

/** The pies' label for a packet no gait reading fell in. */
export const NOT_MEASURED = 'Not measured';

function bandSql(column: string, bands: CadenceBand[]): string {
    return `
        CASE
            WHEN ${column} IS NULL THEN '${NOT_MEASURED}'
            ${bands
                .filter((b) => Number.isFinite(b.max))
                .map((b) => `WHEN ${column} < ${b.max} THEN '${b.label}'`)
                .join('\n            ')}
            ELSE '${bands[bands.length - 1].label}'
        END
    `;
}

/**
 * The gait readings taken inside each packet's window, one median per metric.
 *
 * Gait is a property of the steps rather than a signal of its own: a phone
 * measures it a few dozen times a day, each time over a stretch of a walk, so
 * every reading belongs to the packet that counted those steps. Joined against
 * the steps view rather than the phone's own packets, so a reading taken in an
 * hour the watch holds describes the watch's packet for that hour.
 *
 * An export without gait has no table at all, hence the empty stand-in.
 */
async function gaitPerPacketSql(): Promise<string> {
    if (!(await tableExists('gait_readings'))) {
        return `SELECT NULL::INTEGER AS step_id, NULL::DOUBLE AS walking_speed, NULL::DOUBLE AS step_length WHERE false`;
    }
    return `
        SELECT
            s.step_id,
            median(g.value) FILTER (WHERE g.metric = 'walking_speed') AS walking_speed,
            median(g.value) FILTER (WHERE g.metric = 'step_length') AS step_length
        FROM steps s
        JOIN gait_readings g
            ON g.timestamp >= s.start_timestamp AND g.timestamp <= s.timestamp
        WHERE g.metric IN ('walking_speed', 'step_length')
        GROUP BY s.step_id
    `;
}

/** How long a packet's window ran, which is not how long it was moving. */
const SPAN_BUCKET_SQL = `
    CASE
        WHEN span_seconds < 120 THEN '< 2 min'
        WHEN span_seconds < 600 THEN '2–10 min'
        WHEN span_seconds < 1800 THEN '10–30 min'
        WHEN span_seconds < 3600 THEN '30–60 min'
        ELSE '1 h+'
    END
`;

/**
 * A step packet as the explorer holds it: constellation coordinates plus the
 * dimension fields the pies count and the filters read. x = day epoch (ms), y = fractional hour.
 */
export interface StepBasePoint extends ExplorerPoint {
    stepId: number;
    fCadence: string; // cadence band, or Unknown
    fIntensity: string; // Sedentary | Moderate | Vigorous
    fSpan: string; // how long the packet's window ran
    fSpeed: string; // walking speed band, or Not measured
    fStride: string; // step length band, or Not measured
    /** Wall-clock time the window opened; `at` is when it closed. */
    startedAt: string;
    steps: number;
    /** Movement counted inside the window — the packet's "real" duration. */
    activeMins: number;
    /** Wall-clock length of the window, always ≥ activeMins. */
    spanMins: number;
    distanceMeters: number;
    /** Pace over ALL of the window's movement, walking and running together. */
    cadenceSpm: number | null;
    /**
     * The same window read one counter at a time. A window that held a walk and
     * a run has two paces, and averaging them into `cadenceSpm` describes
     * neither — so the distribution reads these, and only these.
     */
    walkSteps: number;
    walkActiveMins: number;
    walkCadenceSpm: number | null;
    runSteps: number;
    runActiveMins: number;
    runCadenceSpm: number | null;
    /** Median of the gait readings taken in the window, km/h; null when none was. */
    walkingSpeed: number | null;
    /** Same, step length in cm. */
    stepLength: number | null;
}

/**
 * Every point of the explorer, whatever the filters: they are applied in the page.
 */
export async function getStepBasePoints(): Promise<StepBasePoint[]> {
    return query<StepBasePoint>(`
        WITH gait AS (${await gaitPerPacketSql()})
        SELECT
            step_id,
            ${EXPLORER_POINT_SQL},
            CAST(start_timestamp AS VARCHAR) AS started_at,
            ${CADENCE_BUCKET_SQL} AS f_cadence,
            ${INTENSITY_BUCKET_SQL} AS f_intensity,
            ${SPAN_BUCKET_SQL} AS f_span,
            ${bandSql('gait.walking_speed', SPEED_BANDS)} AS f_speed,
            ${bandSql('gait.step_length', STRIDE_BANDS)} AS f_stride,
            gait.walking_speed,
            gait.step_length,
            steps,
            COALESCE(active_seconds, 0) / 60.0 AS active_mins,
            span_seconds / 60.0 AS span_mins,
            COALESCE(distance_meters, 0) AS distance_meters,
            cadence_spm,
            -- Walking is the remainder: only the walking and running counters
            -- are collected, so the totals are exactly their sum.
            steps - COALESCE(running_steps, 0) AS walk_steps,
            (COALESCE(active_seconds, 0) - COALESCE(running_active_seconds, 0)) / 60.0
                AS walk_active_mins,
            CASE
                WHEN active_seconds - COALESCE(running_active_seconds, 0) > 0
                THEN (steps - COALESCE(running_steps, 0))
                    / (active_seconds - COALESCE(running_active_seconds, 0)) * 60
            END AS walk_cadence_spm,
            COALESCE(running_steps, 0) AS run_steps,
            COALESCE(running_active_seconds, 0) / 60.0 AS run_active_mins,
            CASE
                WHEN running_active_seconds > 0 THEN running_steps / running_active_seconds * 60
            END AS run_cadence_spm
        FROM steps
        LEFT JOIN gait USING (step_id)
        ORDER BY timestamp
    `);
}
