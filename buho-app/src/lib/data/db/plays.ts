import type { Play } from '#lib/types/play.ts';
import { trackKeySql } from '../sql/trackKey';
import { localDate, localTimestamp } from '#lib/utils/dates.ts';
import { defineTable } from './table';

/**
 * Plays of every music service. `source` is part of the key because two services
 * are separate observations: a song on Spotify and on Deezer in the same second
 * is two plays, not one seen twice.
 */
export const PLAYS_TABLE = defineTable<Play>()({
    table: 'plays',
    key: ['source', 'timestamp', 'track_name', 'artist_name'],
    columns: {
        source: 'VARCHAR',
        timestamp: ['TIMESTAMP', (play) => localTimestamp(play.timestamp)],
        date: ['DATE', (play) => localDate(play.date)],
        ms_played: 'INTEGER',
        track_name: 'VARCHAR',
        artist_name: 'VARCHAR',
        album_name: 'VARCHAR',
        track_uri: 'VARCHAR',
        isrc: 'VARCHAR',
        platform: 'VARCHAR',
        platform_clean: 'VARCHAR',
        country: 'VARCHAR',
        ip_addr: 'VARCHAR',
        skipped: 'BOOLEAN',
        shuffle: 'BOOLEAN',
        offline: 'BOOLEAN',
        reason_start: 'VARCHAR',
        reason_end: 'VARCHAR',
        episode_name: 'VARCHAR',
        episode_show_name: 'VARCHAR',
        episode_uri: 'VARCHAR',
        incognito_mode: 'BOOLEAN',
        media_type: 'VARCHAR',
    },
    derived: { play_count: 'INTEGER', is_first_play: 'BOOLEAN' },
    // A parse only sees its own file, and plays accumulate across imports and
    // services: a counter fixed there would restart at 1 on every drop, and flag
    // as a discovery on Spotify a song first heard on Deezer.
    afterChange: (table) => [
        `UPDATE ${table} SET play_count = ranked.n, is_first_play = ranked.n = 1
         FROM (
             SELECT rowid AS id, ROW_NUMBER() OVER (
                 PARTITION BY ${trackKeySql()} ORDER BY timestamp, source
             ) AS n
             FROM ${table}
         ) ranked
         WHERE ${table}.rowid = ranked.id`,
    ],
});
