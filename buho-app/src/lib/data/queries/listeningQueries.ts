import { query } from '../db';
import { trackKeySql } from '../sql/trackKey';
import {
    EXPLORER_POINT_SQL,
    facetSql,
    flagSql,
    UNSEARCHED_SQL,
    type ExplorerPoint,
} from './points';
import type { SearchablePoint } from '#lib/explorer/search.ts';

/** A play on the listening Explorer's constellation, with what its filters and its treemap read. */
export interface PlayBasePoint extends ExplorerPoint, SearchablePoint {
    /** Which service recorded the play. */
    source: string;
    fArtist: string;
    fAlbum: string;
    fTrack: string;
    /** One number per track, whatever service played it. See `trackKeySql`. */
    trackNo: number;
    /** `spotify:track:<id>`, to open the track there; null for the other services. */
    trackUri: string | null;
    ip: string;
    platform: string;
    country: string;
    mediaType: string;
    reasonStart: string;
    reasonEnd: string;
    shuffle: string;
    skipped: string;
    offline: string;
    mins: number;
}

/** Every play, in time order. */
export async function getPlayBasePoints(): Promise<PlayBasePoint[]> {
    return query<PlayBasePoint>(`
        SELECT
            ${EXPLORER_POINT_SQL},
            ${UNSEARCHED_SQL},
            source,
            COALESCE(NULLIF(artist_name, ''), 'Unknown') AS f_artist,
            COALESCE(NULLIF(album_name, ''), 'Unknown album') AS f_album,
            COALESCE(NULLIF(track_name, ''), 'Unknown track') AS f_track,
            DENSE_RANK() OVER (ORDER BY ${trackKeySql()}) AS track_no,
            track_uri,
            COALESCE(ms_played, 0) / 60000.0 AS mins,
            ${facetSql('ip_addr')} AS ip,
            ${facetSql('platform_clean')} AS platform,
            ${facetSql('country')} AS country,
            ${facetSql('media_type')} AS media_type,
            ${facetSql('reason_start')} AS reason_start,
            ${facetSql('reason_end')} AS reason_end,
            ${flagSql('shuffle')} AS shuffle,
            ${flagSql('skipped')} AS skipped,
            ${flagSql('offline')} AS offline
        FROM plays
        ORDER BY timestamp
    `);
}
