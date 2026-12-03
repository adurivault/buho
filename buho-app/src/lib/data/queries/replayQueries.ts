/**
 * What the calendar's replay plays on top of the days' tracks: every message,
 * play and Google activity there is, as instants. Which day each one belongs
 * to (04:00 to 04:00, as the day race's) is `buildReplay`'s to say.
 *
 * Takes `loaded` like every calendar read: a module that is not loaded sends no
 * SQL.
 */
import type { ModuleId } from '#lib/data/modules.ts';
import { REPLAY_KIND, type ReplayEventRows } from '#lib/calendar/replay.ts';
import { queryColumnar } from '../db';

/** The modules the replay draws events from, and how each one reads its rows. */
const EVENT_SQL: Partial<Record<ModuleId, string>> = {
    messages: `
        SELECT
            CAST(epoch(timestamp) * 1000 AS BIGINT) AS ms,
            CAST(CASE WHEN direction = 'sent' THEN ${REPLAY_KIND.sent} ELSE ${REPLAY_KIND.received} END AS INTEGER) AS kind
        FROM messages`,
    // A play is stamped at its start (cf. the calendar's day timeline).
    listening: `
        SELECT
            CAST(epoch(timestamp) * 1000 AS BIGINT) AS ms,
            CAST(${REPLAY_KIND.play} AS INTEGER) AS kind
        FROM plays`,
    // A search of any kind (web, images, videos), a YouTube video, a Maps
    // look-up; anything else is just an activity. One mark per service and
    // second: Maps logs a "Viewed area" for every pan and zoom of the map,
    // dozens within one second, and those are one look at the map, not dozens.
    activity: `
        SELECT DISTINCT
            CAST(epoch(date_trunc('second', timestamp)) * 1000 AS BIGINT) AS ms,
            CAST(CASE
                WHEN service IN ('search', 'image-search', 'video-search') THEN ${REPLAY_KIND.search}
                WHEN service = 'youtube' THEN ${REPLAY_KIND.youtube}
                WHEN service = 'maps' THEN ${REPLAY_KIND.maps}
                ELSE ${REPLAY_KIND.activity}
            END AS INTEGER) AS kind
        FROM google_activity`,
};

const EMPTY: ReplayEventRows = { numRows: 0, ms: [], kind: [] };

/** Every event of the loaded modules, oldest first. */
export async function getReplayEvents(loaded: Record<ModuleId, boolean>): Promise<ReplayEventRows> {
    const parts = (Object.keys(EVENT_SQL) as ModuleId[])
        .filter((module) => loaded[module])
        .map((module) => EVENT_SQL[module]);
    if (parts.length === 0) return EMPTY;

    const sql = `${parts.join('\nUNION ALL\n')}\nORDER BY ms`;
    const { numRows, columns } = await queryColumnar(sql);
    return {
        numRows,
        ms: columns.ms as ReplayEventRows['ms'],
        kind: columns.kind as ReplayEventRows['kind'],
    };
}
