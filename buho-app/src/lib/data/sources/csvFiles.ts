/**
 * The spreadsheets Buho reads, by name.
 *
 * Every other format is let in on its extension and sorted out by the parsers.
 * A CSV is not: exports are full of them, a Strava archive alone brings a dozen
 * nobody reads, and each would be counted as a file Buho failed to recognise.
 * A copy keeps its name but for a number: "… (1).csv".
 */
const NAMES = [
    // Apple Music
    'Apple Music Play Activity',
    'Apple Music - (Play History Daily Tracks|Recently Played Tracks|Track Play History)',
    // Apple TV
    'Video Play Activity',
    // Netflix
    'ViewingActivity',
    // Prime Video, which older exports put in front of the name
    '(?:(?:Digital\\.)?PrimeVideo\\.)?Viewing ?History',
    // Fitbit
    'Heart Rate Variability Details - \\d{4}-\\d{2}-\\d{2}',
    'Profile',
    // Oura
    'heartrate',
    'sleepmodel',
];

export const READ_CSV = new RegExp(`(^|/)(${NAMES.join('|')})( ?\\(\\d+\\))?\\.csv$`, 'i');
