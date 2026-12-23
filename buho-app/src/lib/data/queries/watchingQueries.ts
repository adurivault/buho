import {
    EXPLORER_POINT_SQL,
    UNSEARCHED_SQL,
    facetSql,
    flagSql,
    type ExplorerPoint,
} from './points';
import { query } from '#lib/data/db/index.ts';
import type { SearchablePoint } from '#lib/explorer/search.ts';

/** A sitting on the Explorer's constellation, at the time it started. */
export interface ViewingBasePoint extends ExplorerPoint, SearchablePoint {
    mins: number;
    /** The title whole, for the count of different ones. */
    title: string;
    fShow: string;
    /** '' for a film, or a series without seasons. */
    fSeason: string;
    /** "3. Low Tide"; '' for a film. */
    fEpisode: string;
    fKind: string;
    /** The service it was watched on, by its catalog id. */
    fSource: string;
    fProfile: string;
    fDevice: string;
    fCountry: string;
    fAutoplay: string;
}

/** Every point of the explorer, whatever the filters: they are applied in the page. */
export async function getViewingBasePoints(): Promise<ViewingBasePoint[]> {
    return query<ViewingBasePoint>(`
        SELECT
            ${EXPLORER_POINT_SQL},
            ${UNSEARCHED_SQL},
            CAST(seconds_watched / 60.0 AS DOUBLE) AS mins,
            title,
            show_title AS f_show,
            COALESCE(season, '') AS f_season,
            CASE
                WHEN kind = 'film' THEN ''
                ELSE CONCAT_WS('. ', episode_number, COALESCE(episode, 'Unnamed episode'))
            END AS f_episode,
            CASE kind WHEN 'film' THEN 'Films' ELSE 'Series' END AS f_kind,
            source AS f_source,
            ${facetSql('profile')} AS f_profile,
            device_family AS f_device,
            ${facetSql('country')} AS f_country,
            ${flagSql('autoplayed')} AS f_autoplay
        FROM viewings
        ORDER BY timestamp
    `);
}
