/**
 * What Spotify Mapped draws: every track played, message sent or received and
 * Google activity, with what its module's bar groups it by and what its
 * tooltip says. Where each one goes is `placeLayer`'s to say, from the days'
 * tracks.
 *
 * Takes `loaded` like every calendar read: a module that is not loaded sends no
 * SQL.
 */
import type { ModuleId } from '#lib/data/modules.ts';
import type {
    MappedActivityRows,
    MappedMessageRows,
    MappedPlayRows,
    MappedSources,
} from '#lib/calendar/mapped.ts';
import { REPLAY_KIND } from '#lib/calendar/replay.ts';
import { queryColumnar } from '../db';

/** How much of a message's text the tooltip shows, at most. */
const TEXT_CHARS = 160;

/**
 * Every music play with an artist, oldest first, stamped at its start (cf. the
 * replay). Podcasts are left out: their "artist" is the show.
 */
export async function getMappedPlays(): Promise<MappedPlayRows> {
    const sql = `
        SELECT
            CAST(epoch(timestamp) * 1000 AS BIGINT) AS ms,
            artist_name AS grp,
            CAST(${REPLAY_KIND.play} AS INTEGER) AS kind,
            track_name AS track
        FROM plays
        WHERE timestamp IS NOT NULL
          AND artist_name IS NOT NULL
          AND media_type IS DISTINCT FROM 'podcast'
        ORDER BY ms`;
    const { numRows, columns } = await queryColumnar(sql);
    return {
        numRows,
        ms: columns.ms as MappedPlayRows['ms'],
        group: columns.grp as MappedPlayRows['group'],
        kind: columns.kind as MappedPlayRows['kind'],
        track: columns.track as MappedPlayRows['track'],
    };
}

/** Every message, oldest first, by conversation: its contact, or the thread's name. */
export async function getMappedMessages(): Promise<MappedMessageRows> {
    const sql = `
        SELECT
            CAST(epoch(timestamp) * 1000 AS BIGINT) AS ms,
            COALESCE(NULLIF(TRIM(contact), ''), NULLIF(TRIM(thread), '')) AS grp,
            CAST(CASE WHEN direction = 'sent' THEN ${REPLAY_KIND.sent} ELSE ${REPLAY_KIND.received} END AS INTEGER) AS kind,
            CASE WHEN direction = 'sent' THEN NULL ELSE sender END AS sender,
            network,
            CASE
                WHEN length(text) > ${TEXT_CHARS} THEN left(text, ${TEXT_CHARS - 1}) || '…'
                ELSE text
            END AS text,
            NULLIF(media_kind, 'none') AS media_kind
        FROM messages
        WHERE timestamp IS NOT NULL
        ORDER BY ms`;
    const { numRows, columns } = await queryColumnar(sql);
    return {
        numRows,
        ms: columns.ms as MappedMessageRows['ms'],
        group: columns.grp as MappedMessageRows['group'],
        kind: columns.kind as MappedMessageRows['kind'],
        sender: columns.sender as MappedMessageRows['sender'],
        network: columns.network as MappedMessageRows['network'],
        text: columns.text as MappedMessageRows['text'],
        mediaKind: columns.media_kind as MappedMessageRows['mediaKind'],
    };
}

/**
 * Every Google activity, oldest first, by service: a search of any kind, a
 * YouTube video and a Maps look-up each draw their own mark, as in the replay.
 * One per service and second: Maps logs a "Viewed area" for every pan and zoom
 * of the map, dozens within one second, and those are one look, not dozens.
 */
export async function getMappedActivity(): Promise<MappedActivityRows> {
    const sql = `
        SELECT
            CAST(epoch(timestamp) * 1000 AS BIGINT) AS ms,
            service AS grp,
            CAST(CASE
                WHEN service IN ('search', 'image-search', 'video-search') THEN ${REPLAY_KIND.search}
                WHEN service = 'youtube' THEN ${REPLAY_KIND.youtube}
                WHEN service = 'maps' THEN ${REPLAY_KIND.maps}
                ELSE ${REPLAY_KIND.activity}
            END AS INTEGER) AS kind,
            action,
            label,
            secondary
        FROM google_activity
        WHERE timestamp IS NOT NULL
          AND service IS NOT NULL
        QUALIFY row_number() OVER (
            PARTITION BY service, date_trunc('second', timestamp)
            ORDER BY timestamp, act_id
        ) = 1
        ORDER BY ms`;
    const { numRows, columns } = await queryColumnar(sql);
    return {
        numRows,
        ms: columns.ms as MappedActivityRows['ms'],
        group: columns.grp as MappedActivityRows['group'],
        kind: columns.kind as MappedActivityRows['kind'],
        action: columns.action as MappedActivityRows['action'],
        label: columns.label as MappedActivityRows['label'],
        secondary: columns.secondary as MappedActivityRows['secondary'],
    };
}

/** The rows of every loaded module Spotify Mapped draws. */
export async function getMappedSources(loaded: Record<ModuleId, boolean>): Promise<MappedSources> {
    const [listening, messages, activity] = await Promise.all([
        loaded.listening ? getMappedPlays() : undefined,
        loaded.messages ? getMappedMessages() : undefined,
        loaded.activity ? getMappedActivity() : undefined,
    ]);
    return { listening, messages, activity };
}
