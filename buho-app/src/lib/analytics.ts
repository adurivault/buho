// Privacy-first analytics — thin wrapper over Umami's cookieless tracker.
//
// Rules (respect the product's "no user data leaves the browser" promise):
//  - Never pass PII. Only counts, buckets and categorical *dimension keys*
//    (e.g. "artist", "album") — never user *values* (an artist name, a date,
//    a file name, an error message). The keys tell us what people do, not who
//    they are.
//  - Always a safe no-op when Umami is absent: dev, ad-blockers, DNT, etc.
//    Analytics must never throw into app code.
//
// Umami is cookieless and stores no personal data, so this needs no consent
// banner. Page views and time on page are tracked automatically by the script;
// every event below adds the page context (page + mode) so a single event name
// stays readable wherever it was fired from.
//
// One vocabulary, used the same way by every event — Umami breaks properties
// down one at a time, so a name meaning two things is a breakdown that answers
// neither question:
//
//   page     where it happened: the dataset's route ("listening", "steps"), or
//            "home" / "sources" / "viewer" / "other". Added automatically.
//   mode     "guide" | "explore" on a dataset route. Added automatically.
//   module   a dataset acted on: "listening", "positions", "messages"…
//   service  an *export* the rows came from: "spotify", "lastfm", "deezer",
//            "garmin", "google-timeline", "whatsapp"… This is the one an import
//            is about; the module it fills follows from it.
//
//   build    the commit the running code was built from (`version` in
//            vite.config.ts). Added automatically, so any figure splits by
//            deploy: "did the last release fix it?"
//
// Budget: the Umami Cloud free tier counts every pageview *and* every custom
// event against 100k/month. Continuous interactions must therefore go through
// `trackThrottled` / `trackOnce`, and a hard per-page cap guards against a
// runaway loop burning the quota.

import { version } from '$app/env';
import { IMPORT_FAILURES, type ImportFailure } from '#lib/data/import/errors.ts';

declare global {
    interface Window {
        umami?: {
            track: (event: string, data?: Record<string, unknown>) => void;
        };
    }
}

type EventData = Record<string, string | number | boolean>;

/**
 * The full event catalog. Keeping it as a union means a typo is a type error
 * and the dashboard never grows a near-duplicate name.
 */
export type EventName =
    // The import funnel, one event per step so each one breaks down by
    // `service` on its own: howto-open → export-open → import-start → import-done.
    //
    // An export's guide was shown — onboarding, import dialog or /sources, which
    // the page context tells apart.
    | 'howto-open'
    // Left Buho for the provider's own export page — the step nothing after it
    // can observe, and the one the whole funnel waits on.
    | 'export-open'
    // A drop, or a click on a file / folder button (the picker may still be
    // cancelled). Starts and outcomes apart are the imports that killed the tab.
    | 'import-start'
    | 'import-done'
    | 'import-error'
    // One service failed inside a drop the others may have survived — invisible
    // to `import-done` / `import-error`, which only see the drop's overall verdict.
    | 'parse-error'
    // Someone kept what they had loaded in a file, to come back to.
    | 'session-save'
    // The import dialog opened from inside a module.
    | 'import-open'
    | 'geo-enrich'
    | 'demo-load'
    // reading
    | 'section-view'
    // exploration
    | 'filter-set'
    | 'filter-remove'
    | 'filter-clear'
    | 'filter-combo'
    | 'viz-control'
    // A chart was exported as a file (still, clip or GIF). The format and the
    // verdict, never what was in the picture.
    | 'viz-share'
    // Someone sent the app's own address on — the channel it went to, nothing
    // about what they had been looking at when they did.
    | 'app-share'
    // On a phone, someone sent the page to themselves to open on a computer —
    // which screen they did it from and which route it took (share sheet,
    // clipboard, mail app), never the address or where it went.
    | 'send-to-computer'
    // On a phone, someone asked for the full app rather than the phone version —
    // from the landing page or from an Explorer's poster.
    | 'explore-anyway'
    // health
    | 'js-error'
    | 'third-party-error';

/**
 * Which page an event was fired from, derived from the route. The module routes are named after the
 * data, so these are the module ids.
 *
 * Kept as a literal list rather than derived from `DATA_MODULES`: analytics is a leaf that the
 * store imports, and reading the module list here would close the cycle. `analytics.test.ts` fails
 * if a module is ever missing from it.
 */
export type PageKey =
    | 'listening'
    | 'watching'
    | 'positions'
    | 'messages'
    | 'activity'
    | 'steps'
    | 'health'
    | 'photos'
    | 'calendar'
    | 'sources'
    | 'viewer'
    | 'home'
    | 'other';

const PAGES = new Set<string>([
    'listening',
    'watching',
    'positions',
    'messages',
    'activity',
    'steps',
    'health',
    'photos',
    'calendar',
    'sources',
    'viewer',
]);

/** Guide narration vs. Explorer, derived from the route. */
export type ModeKey = 'guide' | 'explore' | 'home' | 'none';

interface PageContext {
    page: PageKey;
    mode: ModeKey;
}

/**
 * Where the page context comes from: the URL, not the caller. Every call site
 * would otherwise have to thread "am I on the maps explorer?" through props.
 */
export function pageContext(): PageContext {
    if (typeof window === 'undefined') return { page: 'other', mode: 'none' };
    const path = window.location.pathname;

    // Matched on any segment rather than the first, so a base path (or a deeper
    // route like /sources/lastfm) still resolves to its section.
    const segments = path.split('/').filter(Boolean);
    const section = segments.find((segment) => PAGES.has(segment));
    const page: PageKey = section ? (section as PageKey) : segments.length === 0 ? 'home' : 'other';

    const mode: ModeKey = path.includes('/guide')
        ? 'guide'
        : path.includes('/explore')
          ? 'explore'
          : page === 'home'
            ? 'home'
            : 'none';

    return { page, mode };
}

// A single page-load never legitimately needs hundreds of events; past the cap
// something is looping and we stop rather than eat the monthly quota.
const MAX_EVENTS_PER_PAGE = 300;
let sent = 0;

/** Fire a custom Umami event. Safe no-op when the tracker is unavailable. */
export function trackEvent(name: EventName, data?: EventData): void {
    if (typeof window === 'undefined') return;
    if (sent >= MAX_EVENTS_PER_PAGE) return;
    sent += 1;
    try {
        window.umami?.track(name, { ...pageContext(), build: version, ...data });
    } catch {
        // analytics must never break the app
    }
}

// Continuous interactions (brush filtering, slider drags, playback scrubbing)
// would otherwise emit hundreds of events. Collapse repeats of the same logical
// action to at most one per window so the data stays meaningful, cheap and
// non-invasive.
const lastSent = new Map<string, number>();

export function trackThrottled(
    name: EventName,
    key: string,
    data?: EventData,
    windowMs = 3000
): void {
    const id = `${name}:${key}`;
    const now = Date.now();
    if (now - (lastSent.get(id) ?? 0) < windowMs) return;
    lastSent.set(id, now);
    trackEvent(name, data);
}

// Reach-style events (a guide section scrolled into view) should count one user
// once, however many times they scroll back past it.
const seen = new Set<string>();

export function trackOnce(name: EventName, key: string, data?: EventData): void {
    const id = `${name}:${key}`;
    if (seen.has(id)) return;
    seen.add(id);
    trackEvent(name, data);
}

/**
 * A chart control was used: an axis picked, a colour mode switched, a playback
 * started. `value` must come from the control's own closed set of options
 * (an axis key, "play", a speed multiplier) — never a value out of the data.
 *
 * Throttled per (viz, control) so dragging a slider or hammering a step button
 * counts as one interaction.
 */
export function trackControl(viz: string, control: string, value: string | number | boolean): void {
    // `vizControl` pre-composes viz × control into one value: Umami breaks each
    // property down on its own, so this is what makes "which control, on which
    // chart" readable without cross-tabbing two properties (it can't).
    trackThrottled(
        'viz-control',
        `${viz}:${control}`,
        { viz, control, vizControl: `${viz}@${control}`, value },
        1500
    );
}

// Lightweight crash visibility. Umami is not an error tracker (no grouping, no
// symbolication — use Sentry if you need that), but a coarse "things are
// breaking, here" signal is cheap. We send the error *name* and *where in our
// own code* it happened, never the message, which could carry user data. A
// chunk, a line and a column are a place in our bundle — code, not data — and
// `npm run symbolicate` turns them back into a line of source, with the source
// maps CI kept for that `build`.

/** How many frames of a stack to send: enough to see the caller's caller. */
const MAX_FRAMES = 3;

/** A stack line that ends on a location: `at f (URL:1:2)`, `f@URL:1:2`, `at URL:1:2`. */
const FRAME = /(https?:\/\/[^\s()]+):(\d+):(\d+)\)?$/;

/**
 * Where in our own code an error went through, top frame first, as
 * `chunk.js:line:col < caller.js:line:col`.
 *
 * Only locations are kept, and only in files of our origin: never the message
 * (Chrome puts it on the first lines of the stack, and it can span several),
 * never a function name, never a frame from an extension or another site.
 * A line has to *end* on one of our locations to count, so a message that
 * merely mentions one cannot ride along.
 */
export function stackFrames(stack: unknown, origin: string): string {
    if (typeof stack !== 'string') return 'none';
    const frames: string[] = [];
    for (const line of stack.split('\n')) {
        const match = FRAME.exec(line.trim());
        if (!match) continue;
        let url: URL;
        try {
            url = new URL(match[1]);
        } catch {
            continue;
        }
        if (url.origin !== origin) continue;
        frames.push(`${url.pathname.split('/').pop()}:${match[2]}:${match[3]}`);
        if (frames.length === MAX_FRAMES) break;
    }
    return frames.length ? frames.join(' < ') : 'none';
}

/**
 * The browser could not fetch one of our own chunks: what an open tab runs
 * into when a deploy has replaced the files it was built against.
 *
 * Every engine words it differently and none gives it a name of its own (it is
 * a plain `TypeError`), so it would hide among real bugs. Recognised here, on
 * the page, and reported as `ChunkLoadError`; the message is still never sent.
 */
export function isChunkLoadError(error: unknown): boolean {
    const message = error instanceof Error ? error.message : '';
    return (
        // Chromium
        message.includes('Failed to fetch dynamically imported module') ||
        // Firefox
        message.includes('error loading dynamically imported module') ||
        // Safari
        message.includes('Importing a module script failed') ||
        // Vite, when what went missing is the chunk's stylesheet
        message.includes('Unable to preload CSS')
    );
}

/** The error's name, with a chunk that failed to load told apart from a bug. */
function errorName(error: unknown, fallback: string): string {
    if (isChunkLoadError(error)) return 'ChunkLoadError';
    return error instanceof Error ? error.name : fallback;
}

/**
 * What a caught error can safely say about itself: its name and the frames of
 * our own code it went through. For the failures the app handles — an import
 * that fell over, a parser that threw — which no window handler ever sees.
 */
export function errorDetails(error: unknown): { name: string; frames: string } {
    return {
        name: errorName(error, typeof error),
        frames: stackFrames(
            (error as Error | null)?.stack,
            typeof window === 'undefined' ? '' : window.location.origin
        ),
    };
}

/**
 * Errors `trackChunkFailure` already reported. Vite announces a failed chunk
 * and then rethrows the very same error, which would otherwise be counted a
 * second time as an uncaught rejection.
 */
const counted = new WeakSet<object>();

function isObject(value: unknown): value is object {
    return typeof value === 'object' && value !== null;
}

/**
 * A chunk failed to load (Vite's `vite:preloadError`). Reported at the source
 * because most of these never become uncaught: the map or the engine that
 * asked for the chunk catches the failure and shows its own message.
 */
export function trackChunkFailure(error: unknown): void {
    if (typeof window === 'undefined') return;
    if (isObject(error)) counted.add(error);
    trackThrottled('js-error', 'chunk', {
        kind: 'chunk',
        name: 'ChunkLoadError',
        frames: stackFrames((error as Error | null)?.stack, window.location.origin),
    });
}

/**
 * The browser saying a resize took more than one frame to settle: an element we
 * measure changed size because of another one we had just measured. Nothing threw
 * and the next frame delivers the rest, but it reaches `window.onerror` all the
 * same, with no error object and the page's own address for a file. Recognised by
 * its message, which every engine words from the same spec; the message is still
 * never sent.
 */
function isResizeNotice(event: ErrorEvent): boolean {
    return !event.error && event.message.startsWith('ResizeObserver loop');
}

export function initErrorTracking(): void {
    if (typeof window === 'undefined') return;

    window.addEventListener('error', (event) => {
        if (isResizeNotice(event)) return;

        // A script from *another origin* throwing — a browser extension, an
        // injected tag, anything the visitor's own setup put on the page. The
        // browser censors all of it for us: no error object, no filename, and a
        // fixed "Script error." message. It reached this handler looking exactly
        // like a crash of ours ("Error", from "unknown"), which is worse than
        // useless in a crash count — nothing here is ours and nothing about it is
        // actionable. Own bucket, so the js-error figure means what it says.
        if (!event.error && !event.filename) {
            trackThrottled('third-party-error', 'cross-origin');
            return;
        }
        if (isObject(event.error) && counted.has(event.error)) return;

        const name = errorName(event.error, 'Error');
        const file = event.filename ? event.filename.split('/').pop() : 'unknown';
        trackThrottled('js-error', `${name}:${file}`, {
            kind: 'error',
            name,
            file: file ?? 'unknown',
            // Where it threw, in the deployed chunk; `frames` adds who called it.
            at: `${event.lineno ?? 0}:${event.colno ?? 0}`,
            frames: stackFrames(event.error?.stack, window.location.origin),
        });
    });

    // A rejected promise nobody caught is the same failure reached through an
    // `await`, so the same event: `kind` tells the two apart. The event carries
    // no file or position of its own; the rejection's stack, when it is an
    // Error, does.
    window.addEventListener('unhandledrejection', (event) => {
        const reason: unknown = event.reason;
        if (isObject(reason) && counted.has(reason)) return;
        const name = errorName(reason, 'UnhandledRejection');
        trackThrottled('js-error', `rejection:${name}`, {
            kind: 'rejection',
            name,
            frames: stackFrames((reason as Error | null)?.stack, window.location.origin),
        });
    });
}

/**
 * Coarse size bucket so we never report an exact, fingerprintable count.
 *
 * The tiers run well past 100k because real imports do: a Garmin archive yields
 * a few hundred thousand track points, a decade of scrobbles the same, and a
 * top tier of ">100k" collapsed every one of them into a single bar — exactly
 * the imports whose duration and failure rate are worth watching.
 */
export function bucket(n: number): string {
    if (n <= 0) return '0';
    if (n < 1_000) return '<1k';
    if (n < 10_000) return '1k-10k';
    if (n < 50_000) return '10k-50k';
    if (n < 100_000) return '50k-100k';
    if (n < 250_000) return '100k-250k';
    if (n < 500_000) return '250k-500k';
    if (n < 1_000_000) return '500k-1M';
    if (n < 5_000_000) return '1M-5M';
    return '>5M';
}

/** Small-count bucket, for things like "how many filters at once". */
export function smallBucket(n: number): string {
    if (n <= 0) return '0';
    if (n <= 3) return String(n);
    if (n <= 10) return '4-10';
    return '>10';
}

/**
 * How many files a drop held, after zips are expanded.
 *
 * `smallBucket` topped out at ">10", which every real export clears in its
 * first folder — a Takeout is thousands of files, and the difference between
 * "one .json" and "a whole unpacked archive" is the most telling thing about
 * how people hand their data over.
 */
export function fileBucket(n: number): string {
    if (n <= 0) return '0';
    if (n <= 3) return String(n);
    if (n <= 10) return '4-10';
    if (n <= 100) return '11-100';
    if (n <= 1_000) return '100-1k';
    if (n <= 10_000) return '1k-10k';
    return '>10k';
}

/** Wall-clock bucket for import / enrichment durations. */
export function durationBucket(ms: number): string {
    if (ms < 1_000) return '<1s';
    if (ms < 5_000) return '1-5s';
    if (ms < 15_000) return '5-15s';
    if (ms < 60_000) return '15-60s';
    // Past a minute is where people start deciding the tab has hung, so the
    // tail is where the tiers have to stay legible rather than pile into ">60s".
    if (ms < 180_000) return '1-3m';
    if (ms < 600_000) return '3-10m';
    return '>10m';
}

/**
 * Import failures classified into a closed set of codes — see
 * `data/import/errors.ts`, which owns the set.
 *
 * Error *messages* are unsafe to send: they interpolate file names, counts and
 * parser output, i.e. the user's own data. The reason code says what broke
 * without saying anything about whose data broke it.
 */
export type FailureReason = ImportFailure;

const FAILURE_CODES = new Set<string>(IMPORT_FAILURES);

/**
 * A failure Buho raised itself carries its code; anything else — DuckDB, the
 * browser — has to be recognised from what it says.
 *
 * The code is read structurally rather than with `instanceof`: an error that
 * crossed a worker boundary is a plain object by the time it lands here, and
 * `analytics.ts` stays a leaf nothing else has to import.
 */
export function failureReason(e: unknown): FailureReason {
    const code = (e as { code?: unknown } | null)?.code;
    if (typeof code === 'string' && FAILURE_CODES.has(code)) return code as FailureReason;

    const message = e instanceof Error ? e.message.toLowerCase() : String(e ?? '').toLowerCase();
    const name = e instanceof Error ? e.name : '';

    if (
        name === 'RangeError' ||
        message.includes('out of memory') ||
        message.includes('allocation')
    )
        return 'out-of-memory';
    if (message.includes('invalid json') || name === 'SyntaxError') return 'invalid-json';
    if (message.includes('zip')) return 'zip-damaged';
    if (message.includes('duckdb') || message.includes('table') || message.includes('query'))
        return 'db-error';
    return 'unknown';
}

/**
 * Signature of the filters currently applied, e.g. "artist+year". Answers
 * "which filters do people combine?" using only dimension keys — never the
 * selected values, which are user data.
 */
export function filterCombo(keys: Iterable<string>): string {
    const sorted = [...keys].sort();
    return sorted.length ? sorted.join('+') : 'none';
}

export {};
