import { query } from '../db';
import { trackKeySql } from '../sql/trackKey';
import { type DateRange, whereClause, type SqlNumber, type SqlText } from './common';

export interface MonthlyCohortPoint {
    month: string; // YYYY-MM-DD (first day of the listening month)
    cohort: string; // YYYY-MM-DD (first day of the month the track was discovered)
    plays: number;
}

/**
 * Monthly listening volume, split by the *discovery cohort* of each played track — the month
 * the track was first ever heard. Unlike recency, a track's cohort never changes, so a song
 * discovered in 2018 keeps its colour forever: old discoveries settle as deep sediment layers
 * at the bottom, fresh discoveries pile bright on top. The discovery month is computed against
 * the global first listen (not the filtered range) so cohorts stay stable when the slider moves.
 */
export async function getMonthlyDiscoveryCohorts(
    dateRange?: DateRange
): Promise<MonthlyCohortPoint[]> {
    const sql = `
        WITH track_first AS (
            SELECT
                ${trackKeySql()} as trackKey,
                DATE_TRUNC('month', MIN(date)) as cohort
            FROM plays
            WHERE date IS NOT NULL AND track_name IS NOT NULL
            GROUP BY 1
        )
        SELECT
            CAST(CAST(DATE_TRUNC('month', p.date) AS DATE) AS VARCHAR) as month,
            CAST(CAST(tf.cohort AS DATE) AS VARCHAR) as cohort,
            CAST(COUNT(*) AS INTEGER) as plays
        FROM plays p
        INNER JOIN track_first tf ON ${trackKeySql('p.')} = tf.trackKey
        ${whereClause(['p.date IS NOT NULL', 'p.track_name IS NOT NULL'], 'p.date', dateRange)}
        GROUP BY month, cohort
        ORDER BY month ASC, cohort ASC
    `;

    try {
        const result = await query<{ month: SqlText; cohort: SqlText; plays: SqlNumber }>(sql);
        return result.map((row) => ({
            month: row.month || '',
            cohort: row.cohort || '',
            plays: Number(row.plays) || 0,
        }));
    } catch (error) {
        console.error('Error fetching discovery cohorts:', error);
        return [];
    }
}
