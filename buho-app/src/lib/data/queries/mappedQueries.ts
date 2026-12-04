/**
 * What Spotify Mapped draws: every track played, with its artist. Where each
 * one goes is `buildMapped`'s to say, from the days' tracks.
 */
import type { MappedPlayRows } from '#lib/calendar/mapped.ts';
import { queryColumnar } from '../db';

/**
 * Every music play with an artist, oldest first, stamped at its start (cf. the
 * replay). Podcasts are left out: their "artist" is the show.
 */
export async function getMappedPlays(): Promise<MappedPlayRows> {
    const sql = `
        SELECT
            CAST(epoch(timestamp) * 1000 AS BIGINT) AS ms,
            artist_name AS artist,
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
        artist: columns.artist as MappedPlayRows['artist'],
        track: columns.track as MappedPlayRows['track'],
    };
}
