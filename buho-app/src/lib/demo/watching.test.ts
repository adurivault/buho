import { describe, expect, it } from 'vitest';
import { viewingOf } from '#lib/data/sources/netflix/parser.ts';
import { generateViewings } from './watching';

const options = { until: new Date(2026, 5, 1) };
const viewings = generateViewings(options)
    .map((row) => viewingOf(row))
    .filter((viewing) => viewing !== null);
const alex = viewings.filter(({ profile }) => profile === 'Alex').reverse();

describe('the sample viewings', () => {
    it('are the same every time', () => {
        expect(generateViewings(options)).toEqual(generateViewings(options));
    });

    it('all read back, none twice at once', () => {
        expect(viewings).toHaveLength(generateViewings(options).length);
        expect(viewings.length).toBeGreaterThan(1000);
        expect(viewings.length).toBeLessThan(5000);
        const overlaps = alex.filter(({ timestamp, secondsWatched }, i) => {
            const next = alex[i + 1];
            return (
                next &&
                Date.parse(`${timestamp.replace(' ', 'T')}Z`) + secondsWatched * 1000 >
                    Date.parse(`${next.timestamp.replace(' ', 'T')}Z`) + 1000
            );
        });
        // The hour the clocks go back to is lived twice.
        expect(overlaps.length).toBeLessThan(3);
    });

    it('are mostly evenings, and mostly series', () => {
        const evening = alex.filter(({ timestamp }) => Number(timestamp.slice(11, 13)) >= 19);
        expect(evening.length / alex.length).toBeGreaterThan(0.6);
        const series = alex.filter(({ kind }) => kind === 'series');
        expect(series.length / alex.length).toBeGreaterThan(0.75);
        expect(new Set(series.map(({ showTitle }) => showTitle)).size).toBeGreaterThan(15);
    });

    it('have a second profile, once there is a second flat', () => {
        const noor = viewings.filter(({ profile }) => profile === 'Noor');
        expect(noor.length).toBeGreaterThan(100);
        expect(noor.at(-1)!.timestamp > alex[0].timestamp).toBe(true);
    });
});
