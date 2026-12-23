// Headless test of the timelapse's SQL against the real engine. The fixtures
// are invented and written as wall-clock strings, the way the app stores them.
import { beforeEach, describe, expect, it } from 'vitest';
import { storeColumns, useHeadlessEngine } from '../db/headless.testutil';
import {
    completeTables,
    dropTable,
    GOOGLE_ACTIVITY_TABLE,
    HEALTH_READINGS_TABLE,
    LOCATION_SEGMENTS_TABLE,
    MESSAGES_TABLE,
    PLAYS_TABLE,
    SLEEP_STRETCHES_TABLE,
    STEP_PACKETS_TABLE,
} from '../db';
import type { DayTallies } from '#lib/calendar/tally.ts';
import type { ModuleId } from '#lib/data/modules.ts';
import { DAY_MS, isoDay } from '#lib/utils/dates.ts';
import type { LoadedModules } from './calendarQueries';
import { ACTIVITY_KINDS } from './positionsQueries';
import { getTimelapsePath, getTimelapseRows } from './timelapseQueries';

const engine = useHeadlessEngine();

const only = (...modules: ModuleId[]): LoadedModules => ({
    listening: modules.includes('listening'),
    positions: modules.includes('positions'),
    watching: modules.includes('watching'),
    messages: modules.includes('messages'),
    activity: modules.includes('activity'),
    steps: modules.includes('steps'),
    health: modules.includes('health'),
    photos: modules.includes('photos'),
});
const ALL = only('listening', 'positions', 'messages', 'activity', 'steps', 'health');

const at = (timestamp: string) => ({ timestamp, date: timestamp.slice(0, 10) });

const play = (when: string, artist: string | null, msPlayed: number | null, media = 'music') => ({
    ...at(when),
    source: 'spotify',
    ms_played: msPlayed,
    track_name: 'Low Light',
    artist_name: artist,
    media_type: media,
});

const message = (when: string, network: string, thread: string, direction = 'sent') => ({
    ...at(when),
    network,
    thread,
    contact: thread,
    sender: 'Me',
    direction,
    text: 'salut',
});

const entry = (
    when: string,
    service: string,
    action: string,
    { isAd = false, label = 'x' } = {}
) => ({
    ...at(when),
    service,
    action,
    label,
    is_ad: isAd,
});

const segment = (
    when: string,
    meters: number | null,
    city: string | null,
    activity: string | null = null
) => ({
    ...at(when),
    source: 'google-timeline',
    end_timestamp: when,
    lat: 45.76,
    lon: 4.84,
    segment_type: meters === null ? 'stationary' : 'moving',
    distance_meters: meters,
    activity_type: activity,
    nearest_city: city,
});

const reading = (when: string, value: number, metric = 'heart_rate') => ({
    ...at(when),
    metric,
    value,
});

beforeEach(async () => {
    await storeColumns(PLAYS_TABLE, [
        play('2025-03-10 08:00:00', 'Marée Basse', 180_000),
        play('2025-03-10 09:00:00', 'Marée Basse', 120_000),
        play('2025-03-10 10:00:00', 'Nordlys', 60_000),
        // A podcast's show and a scrobble without a length.
        play('2025-03-12 10:00:00', 'Morning Show', 600_000, 'podcast'),
        play('2025-03-13 10:00:00', 'Nordlys', null),
    ]);
    await storeColumns(MESSAGES_TABLE, [
        message('2025-03-10 08:00:00', 'whatsapp', 'Sam'),
        message('2025-03-10 08:05:00', 'whatsapp', 'Sam', 'received'),
        // The same name on another network is another conversation.
        message('2025-03-10 09:00:00', 'instagram', 'Sam'),
        message('2025-03-11 09:00:00', 'whatsapp', 'Sam'),
    ]);
    await storeColumns(GOOGLE_ACTIVITY_TABLE, [
        entry('2025-03-10 08:00:00', 'search', 'searched', { label: 'Météo Annecy 2025' }),
        entry('2025-03-10 08:01:00', 'image-search', 'searched', {
            label: 'météo du lac, météo',
        }),
        entry('2025-03-10 08:02:00', 'maps', 'viewed'),
        entry('2025-03-11 08:00:00', 'youtube', 'watched'),
        entry('2025-03-11 08:01:00', 'youtube', 'watched', { isAd: true }),
        entry('2025-03-11 08:02:00', 'youtube', 'liked'),
    ]);
    await storeColumns(LOCATION_SEGMENTS_TABLE, [
        segment('2025-03-10 01:00:00', null, 'Lyon'),
        segment('2025-03-10 09:00:00', 1500, 'Lyon', 'cycling'),
        segment('2025-03-10 22:00:00', null, 'Annecy'),
        segment('2025-03-11 09:00:00', 2500, 'Annecy'),
    ]);
    await storeColumns(STEP_PACKETS_TABLE, [
        { ...at('2025-03-10 08:00:00'), source: 'garmin', steps: 1200 },
        { ...at('2025-03-10 18:00:00'), source: 'garmin', steps: 800 },
    ]);
    await storeColumns(HEALTH_READINGS_TABLE, [
        reading('2025-03-10 03:00:00', 50),
        reading('2025-03-10 03:05:00', 54),
        reading('2025-03-10 18:00:00', 150),
        reading('2025-03-10 03:00:00', 12, 'respiration'),
    ]);
    await completeTables('health');
    engine.sent.length = 0;
});

/** Each row as `day name: value`, a name being what its number stands for. */
function lines({ day, name, value, labels }: DayTallies): string[] {
    return Array.from(day, (at, row) => {
        const label = labels[name[row]] ?? name[row];
        return `${isoDay(at * DAY_MS)} ${label}: ${value[row]}`;
    });
}

describe('getTimelapseRows', () => {
    it('reads each indicator a day at a time', async () => {
        const { amounts, coverage } = await getTimelapseRows(ALL);

        expect(coverage.listening).toEqual({ first: '2025-03-10', last: '2025-03-13' });
        expect(amounts.listened).toEqual([
            { date: '2025-03-10', value: 6 },
            { date: '2025-03-12', value: 10 },
        ]);
        expect(amounts.km).toEqual([
            { date: '2025-03-10', value: 1.5 },
            { date: '2025-03-11', value: 2.5 },
        ]);
        expect(amounts.messages).toEqual([
            { date: '2025-03-10', value: 3 },
            { date: '2025-03-11', value: 1 },
        ]);
        expect(amounts.searches).toEqual([{ date: '2025-03-10', value: 2 }]);
        // The ad and the like are not videos watched.
        expect(amounts.videos).toEqual([{ date: '2025-03-11', value: 1 }]);
        expect(amounts.steps).toEqual([{ date: '2025-03-10', value: 2000 }]);
        // The calmest quarter-hour, not the lowest reading in it.
        expect(amounts.restingRate).toEqual([{ date: '2025-03-10', value: 52 }]);
    });

    it('counts each conversation, artist and city by name', async () => {
        const { tallies, sent } = await getTimelapseRows(ALL);

        // Named after the contact; the same name on another network is apart.
        expect(lines(tallies.conversations!)).toEqual([
            '2025-03-10 Sam: 1',
            '2025-03-10 Sam: 2',
            '2025-03-11 Sam: 1',
        ]);
        expect(tallies.conversations!.labels).toHaveLength(2);
        expect(Array.from(sent!)).toEqual([1, 1, 1]);
        // The podcast is left out; the scrobble still played its artist.
        expect(lines(tallies.artists!)).toEqual([
            '2025-03-10 Marée Basse: 5',
            '2025-03-10 Nordlys: 1',
            '2025-03-13 Nordlys: 0',
        ]);
        expect(lines(tallies.cities!)).toEqual(['2025-03-10 Lyon: 1', '2025-03-11 Annecy: 1']);
    });

    it('counts the searches each word is in, without the filler', async () => {
        const { tallies } = await getTimelapseRows(ALL);

        expect(lines(tallies.words!)).toEqual(
            ['2025-03-10 météo: 2', '2025-03-10 annecy: 1', '2025-03-10 lac: 1'].sort()
        );
    });

    it('splits the kilometres by means of travel', async () => {
        const { tallies } = await getTimelapseRows(ALL);

        expect(tallies.travel!.labels).toEqual([...ACTIVITY_KINDS]);
        expect(lines(tallies.travel!)).toEqual([
            '2025-03-10 Cycling: 1.5',
            '2025-03-11 Other: 2.5',
        ]);
    });

    it('reads the hours each module held anything in', async () => {
        const { hours, tallies } = await getTimelapseRows(ALL);

        expect(lines(hours.listening!).sort()).toEqual([
            '2025-03-10 10: 1',
            '2025-03-10 8: 3',
            '2025-03-10 9: 2',
            '2025-03-12 10: 10',
        ]);
        expect(lines(hours.positions!).sort()).toEqual(['2025-03-10 9: 1.5', '2025-03-11 9: 2.5']);
        expect(lines(hours.steps!).sort()).toEqual(['2025-03-10 18: 800', '2025-03-10 8: 1200']);
        // The rate is averaged; the other metrics of the watch are not heartbeats.
        expect(lines(tallies.heart!).sort()).toEqual(['2025-03-10 18: 150', '2025-03-10 3: 52']);
        expect(hours.health).toBeUndefined();
    });

    it('counts plays when that is the measure', async () => {
        const { amounts } = await getTimelapseRows(only('listening'), 'plays');

        expect(amounts.listened).toEqual([
            { date: '2025-03-10', value: 3 },
            { date: '2025-03-12', value: 1 },
            { date: '2025-03-13', value: 1 },
        ]);
    });

    it('sends nothing for a module that is not loaded', async () => {
        const rows = await getTimelapseRows(only('messages'));

        expect(Object.keys(rows.coverage)).toEqual(['messages']);
        expect(Object.keys(rows.amounts)).toEqual(['messages']);
        expect(engine.sent.length).toBeGreaterThan(0);
        for (const sql of engine.sent) expect(sql).toContain('messages');
    });
});

describe('getTimelapsePath', () => {
    it('keeps a place every ten minutes, in order', async () => {
        await storeColumns(LOCATION_SEGMENTS_TABLE, [
            { ...segment('2025-03-12 09:01:00', 100, 'Lyon'), lat: 45.1 },
            { ...segment('2025-03-12 09:04:00', 100, 'Lyon'), lat: 45.2 },
            { ...segment('2025-03-12 09:12:00', 100, 'Lyon'), lat: 45.3 },
        ]);
        const { time, lat } = await getTimelapsePath();

        expect(Array.from(lat)).toEqual([45.1, 45.3]);
        expect(time[1] - time[0]).toBeCloseTo(11 / 1440, 6);
        expect(isoDay(time[1] * DAY_MS)).toBe('2025-03-12');
    });
});

describe('sleep', () => {
    it('adds up the nights, on the day each ended and in the hours it ran through', async () => {
        const night = (from: string, to: string, minutes: number) => ({
            source: 'garmin',
            timestamp: from,
            date: from.slice(0, 10),
            end_timestamp: to,
            stage: 'asleep' as const,
            night: from,
            slept_minutes: minutes,
        });
        await storeColumns(SLEEP_STRETCHES_TABLE, [
            night('2025-03-09 23:30:00', '2025-03-10 01:15:00', 100),
            night('2025-03-10 23:00:00', '2025-03-11 06:00:00', 400),
        ]);

        const { amounts, hours, nights } = await getTimelapseRows(only('health'));

        expect(amounts.slept).toEqual([
            { date: '2025-03-10', value: 100 },
            { date: '2025-03-11', value: 400 },
        ]);
        expect(nights?.map(({ start, end }) => [start, end])).toEqual([
            [-30, 75],
            [-60, 360],
        ]);
        const { day, name, value } = hours.health!;
        const first = Date.UTC(2025, 2, 9) / 86_400_000;
        expect(Array.from(day, (d, i) => [d - first, name[i], value[i]]).slice(0, 4)).toEqual(
            expect.arrayContaining([
                [0, 23, 30],
                [1, 0, 60],
                [1, 1, 15],
                [1, 23, 60],
            ])
        );
        await dropTable('sleep_stretches');
    });
});
