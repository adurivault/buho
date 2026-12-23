import { forEachJsonItem } from '#lib/data/formats/jsonItems.ts';
import type { TrackFix } from '#lib/data/geo/trackSegments.ts';
import { chunksOf, type ImportEntry, type ParsedRows, type SourceParser } from '../types';
import { fixSegments, readPoint } from './points';
import type { RawDawarichFeature } from './types';

/**
 * Dawarich, the location history people host themselves. It exports two ways:
 *
 *   - The points of a period, as GeoJSON: `export_from_<day>_to_<day>.json`.
 *   - The whole account, as an archive of JSON lines, a file a month:
 *     `points/2025/2025-03.jsonl`, beside the visits, trips and statistics
 *     Dawarich worked out from them, and the files once imported into it.
 *
 * Both hold the same points, so everything in a drop is read into one series
 * before it is cut into trips and stays (see `points.ts`).
 */

const LINES = /\.jsonl$/i;
/** The archive's points, or a month of them taken out of it. */
const POINT_LINES = /(^|\/)points\/|^[^/]+$/i;
/**
 * The period export's other format. A GPX keeps the positions but not what
 * brought each one in, so an old Google Timeline would pass for Dawarich's own
 * recording. It is claimed, or it would be read as a Strava activity, and left
 * unread: the GeoJSON of the same period says it all.
 */
const GPX_EXPORT = /export_from_\d{4}-\d{2}-\d{2}_to_\d{4}-\d{2}-\d{2}.*\.gpx$/i;

/** One line of the archive; a damaged one costs its point, not the month. */
function readLine(line: string): unknown {
    try {
        return JSON.parse(line);
    } catch {
        return null;
    }
}

export const dawarichParser: SourceParser = {
    id: 'dawarich',

    match(entry: ImportEntry, peek: string): number {
        // Nothing else Buho reads ships JSON lines. The ones that are not points
        // are claimed as well: part of the export, not files Buho failed to read.
        if (LINES.test(entry.name)) return 1;
        if (GPX_EXPORT.test(entry.name)) return 2;
        if (!/\.json$/i.test(entry.name)) return 0;
        // The archive's table of contents, which holds no point.
        if (peek.includes('"dawarich_version"')) return 1;
        // Any map can be a FeatureCollection; few note a phone's battery.
        return peek.includes('"FeatureCollection"') &&
            peek.includes('"battery_status"') &&
            peek.includes('"accuracy"')
            ? 3
            : 0;
    },

    async parse(entries: ImportEntry[]): Promise<ParsedRows> {
        const fixes: TrackFix[] = [];
        const keep = (raw: unknown) => {
            const fix = readPoint(raw);
            if (fix) fixes.push(fix);
        };

        for (const entry of entries) {
            if (GPX_EXPORT.test(entry.name)) continue;
            try {
                if (!LINES.test(entry.name)) {
                    // A period can be ten years long, in a single file.
                    await forEachJsonItem(chunksOf(entry), (item) =>
                        keep((item as RawDawarichFeature).properties)
                    );
                } else if (POINT_LINES.test(entry.path)) {
                    for (const line of (await entry.text()).split('\n')) keep(readLine(line));
                }
            } catch (error) {
                // One unreadable month shouldn't cost the user the other years.
                console.warn(`Could not read "${entry.path}":`, error);
            }
        }

        return { positions: fixSegments(fixes) };
    },
};
