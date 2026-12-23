import { describe, it, expect } from 'vitest';
import { fixtureEntries } from '../fixtures.testutil';
import type { ImportEntry } from '../types';
import { routeEntries } from '../registry';
import { appleHealthParser } from './parser';
import { createScanner, parseAppleDate, rowsFromScan } from './records';

const IPHONE =
    'device="&lt;&lt;HKDevice: 0x1&gt;, name:iPhone, manufacturer:Apple Inc., model:iPhone, hardware:iPhone14,5, software:17.2&gt;"';
const WATCH =
    'device="&lt;&lt;HKDevice: 0x2&gt;, name:Apple Watch, manufacturer:Apple Inc., model:Watch, hardware:Watch6,1, software:10.2&gt;"';

const record = (
    type: string,
    device: string,
    unit: string,
    start: string,
    end: string,
    value: number
) =>
    ` <Record type="HKQuantityTypeIdentifier${type}" sourceName="Test" ${device} unit="${unit}" creationDate="${end}" startDate="${start}" endDate="${end}" value="${value}"/>`;

/** Rows from a handful of record lines, read in UTC unless markers say otherwise. */
function rowsOf(lines: string[], zone = 'UTC') {
    const scanner = createScanner();
    for (const line of lines) scanner.line(line);
    return rowsFromScan(scanner.result(), zone);
}

describe('the fixture export', async () => {
    const {
        steps = [],
        gait = [],
        health = [],
        sleep = [],
    } = await appleHealthParser.parse(fixtureEntries('appleHealth'), {
        paths: [],
        hasPathSegment: () => false,
    });

    it("keeps only the phone's own step counts", () => {
        // The copy Garmin Connect wrote into Health has no device and is skipped.
        expect(steps.map((p) => p.steps)).toEqual([812, 1034, 640]);
        expect(steps.every((p) => p.source === 'apple-health')).toBe(true);
    });

    it('puts a winter morning back in winter time', () => {
        // Written as 09:00 +0200, the offset of the summer it was exported in.
        expect(steps[0]).toMatchObject({
            startTimestamp: '2024-01-15 08:00:00',
            timestamp: '2024-01-15 08:08:00',
            date: '2024-01-15',
            spanSeconds: 480,
        });
    });

    it("reads a trip in the zone the phone's bedtimes name", () => {
        expect(steps[2]).toMatchObject({
            startTimestamp: '2024-03-11 08:00:00',
            timestamp: '2024-03-11 08:09:30',
        });
    });

    it('pairs each window with the distance counted over it', () => {
        expect(steps[0].distanceMeters).toBeCloseTo(610);
        expect(steps[2].distanceMeters).toBeNull();
    });

    it('leaves what the phone never measures unknown rather than zero', () => {
        expect(steps[0]).toMatchObject({
            activeSeconds: null,
            cadenceSpm: null,
            runningSteps: null,
            calories: null,
        });
    });

    it("reads what an Apple Watch measures, and not another app's copy", () => {
        expect(health.map(({ timestamp, metric, value }) => [timestamp, metric, value])).toEqual([
            ['2024-01-15 08:01:00', 'heart_rate', 71],
            ['2024-01-15 08:06:00', 'heart_rate', 96.5],
            ['2024-01-15 08:01:00', 'respiration', 14.5],
            ['2024-01-15 08:02:00', 'hrv_sdnn', 48.2],
        ]);
    });

    it('keeps one record of each night, the one with its stages', () => {
        const night = sleep.filter((stretch) => stretch.night.startsWith('2024-01-15 23:10'));
        expect(night.map(({ stage, sleptMinutes }) => [stage, sleptMinutes])).toEqual([
            ['light', 30],
            ['deep', 50],
            ['awake', 0],
            ['light', 324],
            ['rem', 45],
        ]);
        // The phone was put down for the same night: its "in bed" is not a second one.
        expect(sleep.filter(({ stage }) => stage === 'in_bed')).toHaveLength(3);
    });

    it('reads a night abroad on the clock it was slept by', () => {
        expect(sleep.find(({ date }) => date === '2024-03-10')).toMatchObject({
            timestamp: '2024-03-10 22:30:00',
            endTimestamp: '2024-03-11 06:20:00',
            stage: 'in_bed',
            sleptMinutes: 0,
        });
    });

    it('reads the gait readings in the units Buho shows them in', () => {
        const january = gait.filter((r) => r.date === '2024-01-15');
        expect(Object.fromEntries(january.map((r) => [r.metric, r.value]))).toEqual({
            walking_speed: 4.68,
            step_length: 71,
            double_support: expect.closeTo(26.4),
            walking_asymmetry: 2,
        });
        expect(january[0].timestamp).toBe('2024-01-15 08:02:00');
    });
});

describe('records', () => {
    it('converts imperial units', () => {
        const { steps, gait } = rowsOf([
            record(
                'StepCount',
                IPHONE,
                'count',
                '2024-05-01 10:00:00 +0000',
                '2024-05-01 10:05:00 +0000',
                500
            ),
            record(
                'DistanceWalkingRunning',
                IPHONE,
                'mi',
                '2024-05-01 10:00:00 +0000',
                '2024-05-01 10:05:00 +0000',
                0.25
            ),
            record(
                'WalkingSpeed',
                IPHONE,
                'mi/hr',
                '2024-05-01 10:01:00 +0000',
                '2024-05-01 10:02:00 +0000',
                3
            ),
            record(
                'WalkingStepLength',
                IPHONE,
                'in',
                '2024-05-01 10:01:00 +0000',
                '2024-05-01 10:02:00 +0000',
                28
            ),
        ]);
        expect(steps[0].distanceMeters).toBeCloseTo(402.336);
        expect(gait.find((r) => r.metric === 'walking_speed')?.value).toBeCloseTo(4.828);
        expect(gait.find((r) => r.metric === 'step_length')?.value).toBeCloseTo(71.12);
    });

    it('gives the watch every hour it recorded, and the phone the rest', () => {
        const { steps } = rowsOf([
            // 10:00 — both counted the walk, the phone a little more: still the watch's.
            record(
                'StepCount',
                WATCH,
                'count',
                '2024-05-01 10:00:00 +0000',
                '2024-05-01 10:10:00 +0000',
                900
            ),
            record(
                'StepCount',
                IPHONE,
                'count',
                '2024-05-01 10:00:00 +0000',
                '2024-05-01 10:10:00 +0000',
                980
            ),
            // 11:00 — the watch on its charger.
            record(
                'StepCount',
                IPHONE,
                'count',
                '2024-05-01 11:00:00 +0000',
                '2024-05-01 11:10:00 +0000',
                700
            ),
        ]);
        expect(steps.map((p) => p.steps)).toEqual([900, 700]);
    });

    it('skips a unit it cannot convert', () => {
        const { gait } = rowsOf([
            record(
                'WalkingSpeed',
                IPHONE,
                'furlong/fortnight',
                '2024-05-01 10:01:00 +0000',
                '2024-05-01 10:02:00 +0000',
                3
            ),
        ]);
        expect(gait).toEqual([]);
    });
});

describe('parseAppleDate', () => {
    it('applies the written offset', () => {
        expect(parseAppleDate('2024-01-15 09:00:00 +0200')).toBe(
            Date.parse('2024-01-15T07:00:00Z')
        );
        expect(parseAppleDate('2024-01-15 09:00:00 -0500')).toBe(
            Date.parse('2024-01-15T14:00:00Z')
        );
    });

    it('returns NaN on anything else', () => {
        expect(parseAppleDate('2024-01-15T09:00:00Z')).toBeNaN();
    });
});

describe('appleHealthParser', () => {
    const entry = (name: string, content: string): ImportEntry => ({
        path: `apple_health_export/${name}`,
        name,
        peek: async (length) => content.slice(0, length),
        text: async () => content,
        bytes: async () => new TextEncoder().encode(content),
    });

    const HEALTH = '<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE HealthData [\n';
    const MEDICAL = '<?xml version="1.0"?>\n<ClinicalDocument xmlns="urn:hl7-org:v3">';

    it('claims the export by what it opens on, in any language', () => {
        for (const name of ['export.xml', 'Exportieren.xml', 'exportación.xml', '导出.xml']) {
            expect(appleHealthParser.match(entry(name, HEALTH), HEALTH), name).toBe(1);
        }
        expect(appleHealthParser.match(entry('export_cda.xml', MEDICAL), MEDICAL)).toBe(0);
        expect(appleHealthParser.match(entry('notes.txt', HEALTH), HEALTH)).toBe(0);
    });

    it('leaves its medical twin aside without calling it unread', async () => {
        const { matched, unmatched } = await routeEntries([
            entry('exportar.xml', HEALTH),
            entry('exportar_cda.xml', MEDICAL),
        ]);
        expect(matched.get(appleHealthParser)?.map(({ name }) => name)).toEqual(['exportar.xml']);
        expect(unmatched).toEqual([]);
    });
});
