/**
 * The glyphs {@link Icon} can draw, named after what they depict rather than
 * where they're used.
 *
 * Naming them by shape is what lets the two axes disagree where they should:
 * the Steps *dataset* is footprints, while Garmin the *device maker* is its
 * triangle — one glyph per meaning, not one per row of a table. Same for
 * Listening, which is a note: Spotify, Deezer and the others each keep their own
 * mark, on the rows that are actually about them.
 */
export type IconName =
    | 'music-note'
    | 'spotify'
    | 'apple-music'
    | 'deezer'
    | 'lastfm'
    | 'clapperboard'
    | 'netflix'
    | 'prime-video'
    | 'apple-tv'
    | 'map-pin'
    | 'arc'
    | 'dawarich'
    | 'message'
    | 'google-activity'
    | 'footprints'
    | 'heartbeat'
    | 'bed'
    | 'garmin'
    | 'fitbit'
    | 'oura'
    | 'apple-health'
    | 'image'
    | 'flower'
    | 'strava'
    | 'calendar'
    | 'circle-play'
    | 'fast-forward'
    | 'folded-map'
    | 'circles-overlap'
    | 'layout-dashboard'
    | 'book-open'
    | 'chart-no-axes-column'
    | 'trophy'
    | 'scan-face';
