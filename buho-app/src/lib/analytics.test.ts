import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import {
    bucket,
    smallBucket,
    fileBucket,
    durationBucket,
    failureReason,
    filterCombo,
    pageContext,
    trackEvent,
    trackOnce,
    trackThrottled,
    trackControl,
    initErrorTracking,
    stackFrames,
    isChunkLoadError,
    errorDetails,
    trackChunkFailure,
} from './analytics';
import { version } from '$app/env';
import { ImportError, IMPORT_FAILURES } from '#lib/data/import/errors.ts';
import { DATA_MODULES } from '#lib/data/modules.ts';

function useTracker() {
    const track = vi.fn();
    (window as unknown as { umami?: unknown }).umami = { track };
    return track;
}

function setPath(pathname: string) {
    window.history.replaceState({}, '', pathname);
}

describe('analytics buckets', () => {
    it('never reports an exact count', () => {
        expect(bucket(0)).toBe('0');
        expect(bucket(999)).toBe('<1k');
        expect(bucket(42_000)).toBe('10k-50k');
    });

    it('keeps telling imports apart past 100k, where the real ones are', () => {
        expect(bucket(180_000)).toBe('100k-250k');
        expect(bucket(400_000)).toBe('250k-500k');
        expect(bucket(1_000_000)).toBe('1M-5M');
        expect(bucket(9_000_000)).toBe('>5M');
    });

    it('keeps small counts readable but coarse past 3', () => {
        expect(smallBucket(2)).toBe('2');
        expect(smallBucket(7)).toBe('4-10');
        expect(smallBucket(99)).toBe('>10');
    });

    it('separates a loose file from a whole unpacked archive', () => {
        expect(fileBucket(1)).toBe('1');
        expect(fileBucket(40)).toBe('11-100');
        expect(fileBucket(4_000)).toBe('1k-10k');
        expect(fileBucket(80_000)).toBe('>10k');
    });

    it('buckets durations, and keeps the slow tail legible', () => {
        expect(durationBucket(300)).toBe('<1s');
        expect(durationBucket(9_000)).toBe('5-15s');
        expect(durationBucket(120_000)).toBe('1-3m');
        expect(durationBucket(900_000)).toBe('>10m');
    });
});

describe('failureReason', () => {
    it('takes the code from a failure Buho raised itself', () => {
        // The message is what the user reads; classifying by sniffing it would file
        // "…split across several zips…" as a zip failure.
        expect(
            failureReason(
                new ImportError(
                    'empty-selection',
                    'No readable file in what you selected. Big exports are split across several zips.'
                )
            )
        ).toBe('empty-selection');
        expect(
            failureReason(new ImportError('unrecognised', 'Nothing Buho reads in 12 files.'))
        ).toBe('unrecognised');
    });

    it('reads the code structurally, so a worker boundary does not lose it', () => {
        expect(failureReason({ code: 'zip-unsupported', message: 'nope' })).toBe('zip-unsupported');
        // Anything else carrying a `code` is not one of ours.
        expect(failureReason({ code: 'ENOENT' })).toBe('unknown');
    });

    it('still classifies errors that carry no code of their own', () => {
        expect(failureReason(new Error('Invalid JSON format'))).toBe('invalid-json');
        expect(failureReason(new RangeError('too big'))).toBe('out-of-memory');
        expect(failureReason(new Error('DuckDB: table plays does not exist'))).toBe('db-error');
        expect(failureReason(null)).toBe('unknown');
    });

    it('never echoes the message, which can carry the user data', () => {
        const leaky = new Error('Failed to parse /Users/jane/Takeout/Streaming_History_2019.json');
        expect(IMPORT_FAILURES).toContain(failureReason(leaky));
        expect(failureReason(leaky)).not.toContain('jane');
    });
});

describe('filterCombo', () => {
    it('is order-independent so the same combination groups together', () => {
        expect(filterCombo(['year', 'artist'])).toBe('artist+year');
        expect(filterCombo(['artist', 'year'])).toBe('artist+year');
    });

    it('reports "none" for an empty selection', () => {
        expect(filterCombo([])).toBe('none');
    });
});

describe('pageContext', () => {
    it('derives the page and the mode from the route', () => {
        setPath('/listening/explore');
        expect(pageContext()).toEqual({ page: 'listening', mode: 'explore' });

        setPath('/positions/guide');
        expect(pageContext()).toEqual({ page: 'positions', mode: 'guide' });

        setPath('/');
        expect(pageContext()).toEqual({ page: 'home', mode: 'home' });
    });

    it('names every module', () => {
        for (const module of DATA_MODULES) {
            setPath(`${module.section}/explore`);
            expect(pageContext().page).toBe(module.id);
        }
    });

    it('keeps a deeper route inside its section', () => {
        setPath('/sources/lastfm');
        expect(pageContext()).toEqual({ page: 'sources', mode: 'none' });

        setPath('/viewer/garmin');
        expect(pageContext()).toEqual({ page: 'viewer', mode: 'none' });
    });
});

describe('event emission', () => {
    beforeEach(() => {
        setPath('/positions/explore');
        vi.useFakeTimers();
    });

    afterEach(() => {
        vi.useRealTimers();
        delete (window as unknown as { umami?: unknown }).umami;
    });

    it('attaches the page context to every event', () => {
        const track = useTracker();
        trackEvent('filter-clear', { origin: 'pie' });
        expect(track).toHaveBeenCalledWith('filter-clear', {
            page: 'positions',
            mode: 'explore',
            build: version,
            origin: 'pie',
        });
    });

    it('is a no-op when the tracker is absent', () => {
        delete (window as unknown as { umami?: unknown }).umami;
        expect(() => trackEvent('filter-set', { dimension: 'year' })).not.toThrow();
    });

    it('never lets a tracker failure reach app code', () => {
        (window as unknown as { umami?: unknown }).umami = {
            track: () => {
                throw new Error('blocked');
            },
        };
        expect(() => trackEvent('filter-set', { dimension: 'year' })).not.toThrow();
    });

    it('collapses repeated continuous interactions into one event', () => {
        const track = useTracker();
        for (let i = 0; i < 20; i++) trackThrottled('filter-set', 'year', { dimension: 'year' });
        expect(track).toHaveBeenCalledTimes(1);

        vi.advanceTimersByTime(4000);
        trackThrottled('filter-set', 'year', { dimension: 'year' });
        expect(track).toHaveBeenCalledTimes(2);
    });

    it('throttles chart controls per (viz, control)', () => {
        const track = useTracker();
        trackControl('day-race-map', 'color-mode', 'doy');
        trackControl('day-race-map', 'color-mode', 'date');
        trackControl('day-race-map', 'speed', 4);
        expect(track).toHaveBeenCalledTimes(2);
    });

    it('pre-composes viz × control so a single-property breakdown reads it', () => {
        const track = useTracker();
        trackControl('constellation', 'reset-view', true);
        expect(track.mock.calls[0][1]).toMatchObject({
            viz: 'constellation',
            control: 'reset-view',
            vizControl: 'constellation@reset-view',
            value: true,
        });
    });

    it('reports a reached section only once per page load', () => {
        const track = useTracker();
        trackOnce('section-view', 'maps-speed', { section: 'maps-speed' });
        trackOnce('section-view', 'maps-speed', { section: 'maps-speed' });
        expect(track).toHaveBeenCalledTimes(1);
    });
});

/**
 * The two errors that reach `window.onerror` are told apart by what the
 * browser says of each.
 */
describe('error tracking', () => {
    /** What the browser hands over when the throwing script is another origin's. */
    const crossOrigin = () =>
        new ErrorEvent('error', { message: 'Script error.', filename: '', lineno: 0, colno: 0 });

    /** What it hands over for a throw in our own bundle. */
    const ourOwn = () =>
        new ErrorEvent('error', {
            message: 'Uncaught RangeError: nope',
            filename: 'https://buho-app.com/_app/immutable/chunks/app.DEADBEEF.js',
            lineno: 12,
            colno: 34,
            error: new RangeError('nope'),
        });

    // `trackThrottled` keeps a module-level window of what it last sent, so
    // each case has to sit outside the previous one's — otherwise a test that
    // asserts "the message never appears" passes because nothing was sent at
    // all. The clock is moved on rather than the map reset, which is not
    // reachable from here.
    let clock = Date.UTC(2026, 0, 1);
    beforeEach(() => {
        setPath('/positions/explore');
        vi.useFakeTimers();
        clock += 60_000;
        vi.setSystemTime(clock);
    });
    afterEach(() => vi.useRealTimers());

    it('keeps a third party throwing out of the crash count', () => {
        const track = useTracker();
        initErrorTracking();
        window.dispatchEvent(crossOrigin());

        expect(track).toHaveBeenCalledTimes(1);
        expect(track.mock.calls[0][0]).toBe('third-party-error');
    });

    it.each([
        'ResizeObserver loop completed with undelivered notifications.',
        // Older Chromium
        'ResizeObserver loop limit exceeded',
    ])('does not count a layout that took two frames to settle as a crash: %s', (message) => {
        const track = useTracker();
        initErrorTracking();
        window.dispatchEvent(
            new ErrorEvent('error', { message, filename: 'https://buho-app.com/calendar' })
        );

        expect(track).not.toHaveBeenCalled();
    });

    it('reports our own errors with a name, a chunk and a position', () => {
        const track = useTracker();
        initErrorTracking();
        window.dispatchEvent(ourOwn());

        expect(track).toHaveBeenCalledWith(
            'js-error',
            expect.objectContaining({
                kind: 'error',
                name: 'RangeError',
                file: 'app.DEADBEEF.js',
                at: '12:34',
            })
        );
    });

    it('reports an uncaught rejection as a crash of its own kind, without its message', () => {
        const track = useTracker();
        initErrorTracking();
        window.dispatchEvent(
            Object.assign(new Event('unhandledrejection'), { reason: new TypeError('secret') })
        );

        expect(track).toHaveBeenCalledWith(
            'js-error',
            expect.objectContaining({ kind: 'rejection', name: 'TypeError' })
        );
        expect(JSON.stringify(track.mock.calls)).not.toContain('secret');
    });

    it('never sends the message, which could hold user data', () => {
        const track = useTracker();
        initErrorTracking();
        window.dispatchEvent(ourOwn());

        expect(track).toHaveBeenCalled();
        expect(JSON.stringify(track.mock.calls)).not.toContain('nope');
    });
});

describe('stackFrames', () => {
    const origin = 'https://buho-app.com';
    const chunk = (name: string) => `${origin}/_app/immutable/chunks/${name}`;

    it('keeps where our code was, caller after callee, from a Chromium stack', () => {
        const stack = [
            "TypeError: Cannot read properties of undefined (reading 'artist')",
            `    at Ab (${chunk('parser.B1.js')}:1:2345)`,
            `    at async ${chunk('store.C2.js')}:3:44`,
            `    at ${chunk('app.D3.js')}:9:10`,
        ].join('\n');
        expect(stackFrames(stack, origin)).toBe(
            'parser.B1.js:1:2345 < store.C2.js:3:44 < app.D3.js:9:10'
        );
    });

    it('reads the Firefox and Safari shape too', () => {
        const stack = `Ab@${chunk('parser.B1.js')}:1:2345\n@${chunk('store.C2.js')}:3:44`;
        expect(stackFrames(stack, origin)).toBe('parser.B1.js:1:2345 < store.C2.js:3:44');
    });

    it('stops at three frames', () => {
        const stack = [1, 2, 3, 4, 5].map((n) => `    at ${chunk(`c${n}.js`)}:${n}:1`).join('\n');
        expect(stackFrames(stack, origin).split(' < ')).toHaveLength(3);
    });

    it('drops frames from extensions and other sites', () => {
        const stack = [
            '    at chrome-extension://abcdef/content.js:1:1',
            '    at https://tracker.example/t.js:2:2',
            `    at ${chunk('ours.js')}:3:3`,
        ].join('\n');
        expect(stackFrames(stack, origin)).toBe('ours.js:3:3');
    });

    it('never lets the message through, even one that spans lines', () => {
        // Chrome starts the stack with the message, which can quote the user's
        // own data and run over several lines.
        const stack = [
            'Error: could not read /Users/jane/Takeout/Streaming_History.json',
            'line 2 of the message, Jane Doe',
            `    at f (${chunk('ours.js')}:3:3)`,
        ].join('\n');
        const frames = stackFrames(stack, origin);
        expect(frames).toBe('ours.js:3:3');
        expect(frames).not.toContain('jane');
    });

    it('says "none" when there is nothing of ours to say', () => {
        expect(stackFrames(undefined, origin)).toBe('none');
        expect(stackFrames('Error: boom', origin)).toBe('none');
    });
});

describe('chunk failures', () => {
    it('recognises a missing chunk in every engine’s wording', () => {
        for (const message of [
            'Failed to fetch dynamically imported module: https://buho-app.com/_app/x.js',
            'error loading dynamically imported module: https://buho-app.com/_app/x.js',
            'Importing a module script failed.',
            'Unable to preload CSS for /_app/immutable/assets/x.css',
        ]) {
            expect(isChunkLoadError(new TypeError(message))).toBe(true);
        }
        expect(isChunkLoadError(new TypeError('x is undefined'))).toBe(false);
    });

    it('names a caught failure and where it happened, never what it said', () => {
        const error = new TypeError('secret value');
        error.stack = `TypeError: secret value\n    at f (${window.location.origin}/_app/x.js:1:2)`;
        expect(errorDetails(error)).toEqual({ name: 'TypeError', frames: 'x.js:1:2' });
        expect(errorDetails('a thrown string')).toEqual({ name: 'string', frames: 'none' });
    });
});

describe('error tracking frames', () => {
    let clock = Date.UTC(2027, 0, 1);
    beforeEach(() => {
        setPath('/listening/explore');
        vi.useFakeTimers();
        clock += 60_000;
        vi.setSystemTime(clock);
    });
    afterEach(() => vi.useRealTimers());

    const ours = (file: string) => `${window.location.origin}/_app/immutable/chunks/${file}`;

    it('sends where an uncaught error went through, and the build it ran', () => {
        const track = useTracker();
        initErrorTracking();
        const error = new RangeError('nope');
        error.stack = `RangeError: nope\n    at a (${ours('a.js')}:1:2)\n    at b (${ours('b.js')}:3:4)`;
        window.dispatchEvent(
            new ErrorEvent('error', { filename: ours('a.js'), lineno: 1, colno: 2, error })
        );

        expect(track).toHaveBeenCalledWith(
            'js-error',
            expect.objectContaining({ frames: 'a.js:1:2 < b.js:3:4', build: version })
        );
    });

    it('gives a rejection the frames its event lacks', () => {
        const track = useTracker();
        initErrorTracking();
        const reason = new TypeError('private');
        reason.stack = `TypeError: private\n    at a (${ours('c.js')}:5:6)`;
        window.dispatchEvent(Object.assign(new Event('unhandledrejection'), { reason }));

        expect(track).toHaveBeenCalledWith(
            'js-error',
            expect.objectContaining({ kind: 'rejection', name: 'TypeError', frames: 'c.js:5:6' })
        );
        expect(JSON.stringify(track.mock.calls)).not.toContain('private');
    });

    it('files a missing chunk apart from bugs, and counts it once', () => {
        const track = useTracker();
        initErrorTracking();
        const reason = new TypeError('Failed to fetch dynamically imported module: x');

        // Vite announces it, then rethrows the same error.
        trackChunkFailure(reason);
        window.dispatchEvent(Object.assign(new Event('unhandledrejection'), { reason }));

        expect(track).toHaveBeenCalledTimes(1);
        expect(track).toHaveBeenCalledWith(
            'js-error',
            expect.objectContaining({ kind: 'chunk', name: 'ChunkLoadError' })
        );
    });

    it('still names a missing chunk Vite never announced', () => {
        const track = useTracker();
        initErrorTracking();
        const reason = new TypeError('Importing a module script failed.');
        window.dispatchEvent(Object.assign(new Event('unhandledrejection'), { reason }));

        expect(track).toHaveBeenCalledWith(
            'js-error',
            expect.objectContaining({ kind: 'rejection', name: 'ChunkLoadError' })
        );
    });
});
