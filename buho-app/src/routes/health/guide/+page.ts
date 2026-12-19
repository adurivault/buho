/**
 * Rendered on the server, like `/` and `/sources`.
 *
 * The guide's charts draw readings that only exist in the tab, but its prose
 * says what a Garmin export holds about heart rate, stress and breathing,
 * which is worth finding before you have one. Prerendered with nothing loaded,
 * the page is that prose; the charts join it once an export is dropped.
 */
export const ssr = true;
