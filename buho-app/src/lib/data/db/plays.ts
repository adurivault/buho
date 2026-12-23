import type { Play } from '#lib/types/play.ts';
import { trackKeySql } from '../sql/trackKey';
import { localDate, localTimestamp } from '#lib/utils/dates.ts';
import { defineTable } from './table';

/** A title as every service writes it, without the "(Live)" or " - Remastered" some of them add. */
const titleSql = (row: string) =>
    `LOWER(TRIM(regexp_replace(${row}.track_name, '( - |[(\\[]).*$', '')))`;

/**
 * Mark the scrobbles of a play another service recorded.
 *
 * Last.fm plays nothing: it writes down what a player tells it, and that player
 * is often Spotify or Deezer. Loaded next to their own exports, each song would
 * count twice. Theirs is the one kept, since it says how long you listened.
 *
 * A scrobble carries the instant its song started, and is that of a play when:
 *
 * - it falls within seconds of the start of one, whatever the title: a
 *   compilation or a featured artist is seldom named the same on both sides;
 * - or its title is that of a play ending within the hour or so that follows. A
 *   play is dated from its end and lasts the time listened, so one paused halfway
 *   seems to start later than it did.
 *
 * Deezer's date does not say which end of the play it is, so both are allowed.
 */
const supersedeSql = (table: string) => [
    `UPDATE ${table} SET superseded = FALSE`,
    `UPDATE ${table} SET superseded = TRUE
     FROM (
         WITH recorded AS (
             SELECT
                 ${titleSql('play')} AS title,
                 CASE source WHEN 'deezer' THEN timestamp ELSE timestamp - listened END AS started,
                 CASE source WHEN 'deezer' THEN timestamp + listened ELSE timestamp END AS ended,
                 timestamp - listened AS earliest
             FROM (
                 SELECT *, to_milliseconds(COALESCE(ms_played, 0)) AS listened
                 FROM ${table}
                 WHERE source <> 'lastfm' AND ms_played IS DISTINCT FROM 0
             ) play
         ),
         scrobbles AS (
             SELECT rowid AS id, timestamp AS heard, ${titleSql('scrobble')} AS title
             FROM ${table} scrobble
             WHERE source = 'lastfm'
         )
         SELECT id
         FROM scrobbles ASOF JOIN recorded
             ON heard - INTERVAL 10 SECOND <= started
         WHERE started <= heard + INTERVAL 10 SECOND
         UNION
         SELECT id
         FROM scrobbles ASOF JOIN recorded
             ON scrobbles.title = recorded.title AND heard - INTERVAL 1 MINUTE <= ended
         WHERE earliest <= heard + INTERVAL 1 HOUR
     ) twice
     WHERE ${table}.rowid = twice.id`,
];

/**
 * Plays of every music service. `source` is part of the key because two services
 * are separate observations: a song on Spotify and on Deezer in the same second
 * is two plays, not one seen twice.
 *
 * Views read the `plays` view, never this table: it leaves out the scrobbles of
 * plays another export has. The guides are the exception, each about one export
 * and everything in it.
 */
export const PLAYS_TABLE = defineTable<Play>()({
    table: 'play_records',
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
    derived: { play_count: 'INTEGER', is_first_play: 'BOOLEAN', superseded: 'BOOLEAN' },
    // A parse only sees its own file, and plays accumulate across imports and
    // services: a counter fixed there would restart at 1 on every drop, and flag
    // as a discovery on Spotify a song first heard on Deezer.
    // A scrobble left out is no play, so it has no rank.
    afterChange: (table) => [
        ...supersedeSql(table),
        `UPDATE ${table} SET play_count = ranked.n, is_first_play = ranked.n = 1
         FROM (
             SELECT rowid AS id, ROW_NUMBER() OVER (
                 PARTITION BY ${trackKeySql()} ORDER BY timestamp, source
             ) AS n
             FROM ${table}
             WHERE NOT superseded
         ) ranked
         WHERE ${table}.rowid = ranked.id`,
        // Survives the column being NULL before a recompute.
        `CREATE OR REPLACE VIEW plays AS
         SELECT * FROM ${table} WHERE superseded IS NOT TRUE`,
    ],
});
