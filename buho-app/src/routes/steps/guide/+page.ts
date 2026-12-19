/**
 * Rendered on the server, like `/` and `/sources`.
 *
 * The guide's charts draw counters that only exist in the tab, but its prose
 * says how a Garmin watch counts steps, which is worth finding before you
 * have an export. Prerendered with nothing loaded, the page is that prose;
 * the charts join it once an export is dropped.
 */
export const ssr = true;
