import { describe, expect, it } from 'vitest';
import { resolveNights } from '#lib/data/sources/appleHealth/sleep.ts';
import { generateNights } from './nights';

const nights = resolveNights(generateNights({ until: new Date(2026, 5, 1) }));

describe('the sample nights', () => {
    it('are most of the nights of the life', () => {
        expect(nights.length).toBeGreaterThan(1100);
        expect(nights.length).toBeLessThan(1500);
    });

    it('last what a night does, with every stage in its place', () => {
        const hours = nights
            .map((night) => (night.at(-1)!.endMs - night[0].startMs) / 3600_000)
            .sort((a, b) => a - b);
        expect(hours[Math.floor(hours.length / 2)]).toBeGreaterThan(6);
        expect(hours[Math.floor(hours.length / 2)]).toBeLessThan(9);
        const deep = nights.flatMap((night) =>
            night.flatMap((span) =>
                span.stage === 'deep' ? [(span.startMs - night[0].startMs) / 3600_000] : []
            )
        );
        expect(deep.reduce((a, b) => a + b, 0) / deep.length).toBeLessThan(3);
    });

    it('never overlap', () => {
        const spans = nights.flat();
        expect(spans.every((span, i) => i === 0 || span.startMs >= spans[i - 1].endMs)).toBe(true);
    });
});
