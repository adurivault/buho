import { asset } from '$app/paths';
import type { ModuleId } from '#lib/data/modules.ts';

/**
 * The explorer captures shown before anything is loaded, and where each one
 * holds its crop.
 *
 * `npm run shots` (scripts/shots.mjs) writes them to static/shots/, one file
 * per theme, from the demo data only. Its list of what to capture and this one
 * of what to show are kept apart, the script being plain JavaScript; the test
 * beside this file holds the two together by checking every file named here
 * exists.
 */

export type Theme = 'light' | 'dark';

/** The modules whose main chart is a constellation. */
type Charted = Exclude<ModuleId, 'health'>;

/**
 * Every capture there is. A union rather than a string so `asset()`, which is
 * typed against the files in static/, rejects a name with no file behind it.
 */
export type ShotFile =
    | `${ModuleId}-page`
    | `${Charted}-constellation`
    | 'listening-artists'
    | 'watching-series'
    | 'positions-map'
    | 'messages-conversations'
    | 'activity-channels'
    | 'steps-cadence'
    | 'health-heart-rate'
    | 'health-stress'
    | 'health-sleep'
    | 'photos-faces'
    | 'calendar-year'
    | 'calendar-clock'
    | 'timelapse-board'
    | 'timelapse-orbit'
    | 'replay-map'
    | 'replay-close'
    | 'mapped-map'
    | 'mapped-close';

export interface Shot {
    /** static/shots/<file>-<theme>.webp */
    file: ShotFile;
    /** Where the picture stays anchored when its card crops it (`object-position`). */
    focus: string;
    /**
     * A credit the picture has to carry: the map tiles' licence. `label` is
     * what fits on the picture; `full` is the whole notice, on hover, as
     * MapLibre itself compacts it on a small map.
     */
    credit?: { label: string; full: string };
}

/** A welcome's pair: the explorer's main chart, and a second one of another kind. */
export interface Preview {
    main: Shot;
    side: Shot;
}

const MAP_CREDIT = {
    label: '© OpenStreetMap',
    full: 'OpenFreeMap © OpenMapTiles, data © OpenStreetMap contributors',
};

const constellation = (module: Charted): Shot => ({
    file: `${module}-constellation`,
    focus: 'left top',
});

/** The whole explorer page, as a module's home tile shows it. */
const page = (module: ModuleId): Shot => ({ file: `${module}-page`, focus: 'left top' });

/** Per module: its welcome's pair, and its whole explorer page for the home. */
export const MODULE_SHOTS: Record<ModuleId, Preview & { page: Shot }> = {
    listening: {
        page: page('listening'),
        main: constellation('listening'),
        side: { file: 'listening-artists', focus: 'center top' },
    },
    watching: {
        page: page('watching'),
        main: constellation('watching'),
        side: { file: 'watching-series', focus: 'center' },
    },
    positions: {
        page: page('positions'),
        main: constellation('positions'),
        side: { file: 'positions-map', focus: 'center', credit: MAP_CREDIT },
    },
    messages: {
        page: page('messages'),
        main: constellation('messages'),
        side: { file: 'messages-conversations', focus: 'center top' },
    },
    activity: {
        page: page('activity'),
        main: constellation('activity'),
        side: { file: 'activity-channels', focus: 'center 80%' },
    },
    steps: {
        page: page('steps'),
        main: constellation('steps'),
        side: { file: 'steps-cadence', focus: 'center 70%' },
    },
    health: {
        page: page('health'),
        main: { file: 'health-heart-rate', focus: 'left top' },
        side: { file: 'health-stress', focus: 'left center' },
    },
    photos: {
        page: page('photos'),
        main: constellation('photos'),
        side: { file: 'photos-faces', focus: '70% center' },
    },
};

/** The health raster on the nights, for the exports that are mostly about them. */
export const SLEEP_SHOT: Shot = { file: 'health-sleep', focus: 'left top' };

/** The calendar's pair: a year's lanes, and the same year round a clock. */
export const CALENDAR_SHOTS: Preview = {
    main: { file: 'calendar-year', focus: 'left top' },
    side: { file: 'calendar-clock', focus: 'center' },
};

/** The timelapse's pair, stopped partway: the whole board, its map included, and the conversations. */
export const TIMELAPSE_SHOTS: Preview = {
    main: { file: 'timelapse-board', focus: 'left top', credit: MAP_CREDIT },
    side: { file: 'timelapse-orbit', focus: 'center' },
};

/**
 * The replay's pair, at six in the evening: the whole history as the page
 * frames it, and the city's centre closer in. Both are maps, so both carry
 * the tiles' credit.
 */
export const REPLAY_SHOTS: Preview = {
    main: { file: 'replay-map', focus: 'center', credit: MAP_CREDIT },
    side: { file: 'replay-close', focus: 'center', credit: MAP_CREDIT },
};

/** Spotify Mapped's pair: every play as the page frames them, and the city's centre closer in. */
export const MAPPED_SHOTS: Preview = {
    main: { file: 'mapped-map', focus: 'center', credit: MAP_CREDIT },
    side: { file: 'mapped-close', focus: 'center', credit: MAP_CREDIT },
};

/** Where one theme's capture is served. */
export function shotSrc(shot: Shot, theme: Theme): string {
    return asset(`shots/${shot.file}-${theme}.webp`);
}
