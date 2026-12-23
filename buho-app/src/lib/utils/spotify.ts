/**
 * What a Spotify export says in codes: a track's address, why a play started or
 * ended.
 *
 * An address becomes a public web link, opened only on a click: no user data
 * goes with it.
 */

const URI_PATTERN = /^spotify:(track|episode|album|artist):([A-Za-z0-9]+)$/;

/** `spotify:track:ID` → `https://open.spotify.com/track/ID`, or null if invalid. */
export function spotifyUrl(uri: string | null | undefined): string | null {
    const match = URI_PATTERN.exec(uri ?? '');
    if (!match) return null;
    const [, type, id] = match;
    return `https://open.spotify.com/${type}/${id}`;
}

/**
 * Spotify records why a play started and why it ended as short internal codes
 * ("fwdbtn", "trackdone"). Unmapped codes are returned as-is rather than hidden:
 * the export occasionally carries ones not in this list.
 */
const REASON_LABELS: Record<string, string> = {
    trackdone: 'the previous track finished',
    fwdbtn: 'you skipped forward',
    backbtn: 'you skipped back',
    clickrow: 'you picked it from a list',
    playbtn: 'you pressed play',
    appload: 'the app opened',
    remote: 'another device',
    uriopen: 'a link was opened',
    trackerror: 'a playback error',
    endplay: 'playback was stopped',
    logout: 'you logged out',
    'unexpected-exit': 'the app closed unexpectedly',
    'unexpected-exit-while-paused': 'the app closed while paused',
    // Apple Music's, for what Spotify has no word for.
    playback_manually_paused: 'you paused it',
    playback_suspended: 'playback was suspended',
    exited_application: 'you closed the app',
    session_timed_out: 'it stayed paused too long',
    scrub_begin: 'you moved along the track',
    scrub_end: 'you moved along the track',
    failed_to_load: 'it could not be loaded',
    not_applicable: 'no reason written',
};

/** Same codes, phrased for the end of a play rather than the start. */
const END_REASON_LABELS: Record<string, string> = {
    ...REASON_LABELS,
    trackdone: 'the track finished',
};

export function formatPlayReason(
    reason: string | null | undefined,
    position: 'start' | 'end' = 'start'
): string | null {
    if (!reason) return null;
    const labels = position === 'end' ? END_REASON_LABELS : REASON_LABELS;
    return labels[reason] ?? reason;
}
