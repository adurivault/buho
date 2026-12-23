import { describe, expect, it } from 'vitest';
import { lifeDays, type Trip } from './life';

/**
 * The shared calendar is uneven on purpose: these hold it to the turns the
 * samples depend on, so a change to the model cannot flatten it unnoticed.
 */

const days = lifeDays({ until: new Date('2026-06-30') });
const count = (keep: (day: (typeof days)[number]) => boolean) => days.filter(keep).length;

describe('the life turns halfway', () => {
    it('moves once, then works from home two days a week', () => {
        const moved = days.findIndex((day) => day.phase === 'B');
        expect(moved).toBeGreaterThan(days.length * 0.4);
        expect(days.slice(moved).every((day) => day.phase === 'B')).toBe(true);
        // Before the move, only the sprained ankle keeps it at home.
        expect(count((day) => day.kind === 'remote' && day.phase === 'A' && !day.laidUp)).toBe(0);
        expect(count((day) => day.kind === 'remote')).toBeGreaterThan(80);
    });

    it('spends a few weeks between the two jobs', () => {
        expect(count((day) => day.kind === 'off')).toBeGreaterThan(10);
        expect(count((day) => day.kind === 'off')).toBeLessThan(20);
    });

    it('takes up running late, and races once', () => {
        const first = days.findIndex((day) => day.run !== 'none');
        expect(first).toBeGreaterThan(days.length * 0.6);
        expect(count((day) => day.run === 'race')).toBe(1);
        expect(days[days.length - 1].fitness).toBeGreaterThan(0.6);
    });

    it('runs more and more until the race, and little after it', () => {
        const first = days.findIndex((day) => day.run !== 'none');
        const race = days.findIndex((day) => day.run === 'race');
        const middle = Math.round((first + race) / 2);
        const often = (from: number, to: number) =>
            days.slice(from, to).filter((day) => day.run !== 'none').length / (to - from);
        expect(often(middle, race)).toBeGreaterThan(often(first, middle) * 1.2);
        expect(often(race + 1, days.length)).toBeLessThan(often(middle, race) * 0.6);
    });
});

describe('the trips', () => {
    const trips = [...new Set(days.flatMap((day) => (day.trip ? [day.trip] : [])))];
    const dayAfter = (date: string) =>
        new Date(Date.parse(date) + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

    it('goes away often, to many places, by every means there is', () => {
        expect(trips.length).toBeGreaterThan(35);
        expect(new Set(trips.map(({ city }) => city)).size).toBeGreaterThan(20);
        expect(new Set(trips.map(({ mode }) => mode))).toEqual(
            new Set(['train', 'plane', 'car', 'ferry'])
        );
        expect(new Set(trips.map(({ purpose }) => purpose))).toEqual(
            new Set(['holiday', 'family', 'work'])
        );
    });

    it('goes on from one stage of a journey to the next without a day at home', () => {
        const onward = trips.filter((trip) => trip.next && trip !== trips.at(-1));
        expect(onward.length).toBeGreaterThan(8);
        for (const trip of onward) {
            const following: Trip = trips[trips.indexOf(trip) + 1];
            expect(following.city).toBe(trip.next);
            expect(following.before).toBe(trip.city);
            expect(following.from).toBe(dayAfter(trip.to));
        }
    });

    it('stays at home with a cold, a bad ankle or a race to run', () => {
        const away = days.filter((day) => day.trip);
        expect(away.every((day) => day.kind !== 'sick' && !day.laidUp && day.run === 'none')).toBe(
            true
        );
        // Most of the life is still at home.
        expect(away.length / days.length).toBeLessThan(0.2);
    });
});

describe('the weeks are not all alike', () => {
    it('goes out more in summer than in winter', () => {
        const outings = (months: number[]) => {
            const span = days.filter(
                (day) => months.includes(day.start.getMonth()) && day.kind !== 'holiday'
            );
            return span.reduce((sum, day) => sum + day.outings.length, 0) / span.length;
        };
        expect(outings([5, 6, 7])).toBeGreaterThan(outings([0, 1, 11]) * 1.2);
    });

    it('stays in for weeks on a sprained ankle', () => {
        const laidUp = days.filter((day) => day.laidUp);
        expect(laidUp.length).toBeGreaterThan(30);
        expect(laidUp.every((day) => day.outings.length === 0 && day.run === 'none')).toBe(true);
    });

    it('has trips, colds, late nights and three weeks without the watch', () => {
        expect(count((day) => day.kind === 'holiday')).toBeGreaterThan(60);
        expect(count((day) => day.kind === 'sick')).toBeGreaterThan(6);
        expect(count((day) => day.late)).toBeGreaterThan(40);
        expect(count((day) => day.watchless)).toBeGreaterThan(15);
    });
});
