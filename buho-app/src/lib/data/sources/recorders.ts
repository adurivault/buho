/**
 * What each recorder of positions and steps is worth against the others.
 *
 * Several of them log the same life at different resolutions, and stacking them
 * raw says you were in three places at once, or walked a day twice.
 */

/**
 * The recorders of positions, best first: which one wins a minute two of them
 * both hold, and what the silence around a recording means.
 *
 * Garmin comes ahead of Strava because they are usually the *same* recording
 * twice over: the watch writes the file, Strava receives a copy and normalises
 * it to UTC, so only the watch's own file knows what time of day it was. Both
 * are ahead of a phone, which samples once a minute where they sample once a
 * second. Arc, Dawarich and Google Timeline are all that phone, Google the
 * coarsest of the three: a point every minute or two, where the others keep one
 * every thirty seconds. Arc comes first for knowing a visit from a trip, which
 * Dawarich leaves to its silences.
 *
 * `continuous`: a phone logs a life, so a stretch with no point is a stretch
 * where nothing moved. A watch records an activity and nothing else: the hours
 * between two runs are not a stay somewhere. Filling them in — time credited to
 * the last position, a dot held at home from 04:00 — is a true reading of the
 * first and pure invention over the second.
 */
const POSITION_RECORDERS = [
    { source: 'garmin', continuous: false },
    { source: 'strava', continuous: false },
    { source: 'arc', continuous: true },
    { source: 'dawarich', continuous: true },
    { source: 'google-timeline', continuous: true },
];

/**
 * The recorders of steps, best first: what is worn all day ahead of the phone,
 * carried some of it, and of those the watch that says how the steps were made. Only settles an hour both claim equally.
 */
const STEP_RECORDERS = [{ source: 'garmin' }, { source: 'fitbit' }, { source: 'apple-health' }];

/** A recorder's place in its list, over a `source` column: lower is better, and unlisted ranks last. */
function rankSql(recorders: { source: string }[], column: string): string {
    const ranks = recorders.map(({ source }, rank) => `WHEN '${source}' THEN ${rank}`).join(' ');
    return `CASE ${column} ${ranks} ELSE ${recorders.length} END`;
}

export const positionRankSql = (column = 'source') => rankSql(POSITION_RECORDERS, column);
export const stepRankSql = (column = 'source') => rankSql(STEP_RECORDERS, column);

const EPISODIC = POSITION_RECORDERS.filter(({ continuous }) => !continuous).map(
    ({ source }) => source
);

/**
 * Whether a source's silence can be read as "still there". An unknown source
 * counts as one logging a life: reading it as episodic would silently drop time
 * nobody meant to drop.
 */
export function isContinuousSource(source: string): boolean {
    return !EPISODIC.includes(source);
}

/** The same test in SQL, over a `source` column. */
export const IS_CONTINUOUS_SOURCE_SQL = `source NOT IN (${EPISODIC.map((s) => `'${s}'`).join(', ')})`;
