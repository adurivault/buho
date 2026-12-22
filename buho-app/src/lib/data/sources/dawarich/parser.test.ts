import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fixtureEntries } from '../fixtures.testutil';
import { readDrop, routeEntries } from '../registry';
import type { ImportEntry } from '../types';

beforeEach(() => {
    vi.spyOn(Date.prototype, 'getTimezoneOffset').mockReturnValue(-60);
});
afterEach(() => {
    vi.restoreAllMocks();
});

function entry(path: string, content: string): ImportEntry {
    return {
        path,
        name: path.split('/').at(-1)!,
        peek: async (length) => content.slice(0, length),
        text: async () => content,
        bytes: async () => new TextEncoder().encode(content),
    };
}

const isGeoJson = ({ name }: ImportEntry) => name.startsWith('export_from_');
const geoJson = () => fixtureEntries('dawarich').filter(isGeoJson);
const archive = () => fixtureEntries('dawarich').filter((e) => !isGeoJson(e));

const line = (timestamp: number, latitude: string) =>
    JSON.stringify({ timestamp, latitude, longitude: '3.0', accuracy: 10 });

describe('dawarichParser', () => {
    /**
     * The fixture's month: home, a trip, a place, with a wild fix, an impossible
     * one and one imported from Google scattered along the way.
     */
    it('reads a period exported as GeoJSON', async () => {
        const { positions, failures, unrecognisedFiles } = await readDrop(geoJson());
        expect(failures).toEqual([]);
        expect(unrecognisedFiles).toBe(0);
        expect(new Set(positions.map((p) => p.date))).toEqual(new Set(['2025-03-14']));
        expect(
            positions
                .filter((p) => p.segmentType === 'stationary')
                .map((p) => [p.timestamp, p.endTimestamp])
        ).toEqual([
            ['2025-03-14 08:00:20', '2025-03-14 09:30:00'],
            ['2025-03-14 09:35:00', '2025-03-14 13:00:00'],
        ]);
        expect(positions.every((p) => p.lat < 47.1 && p.lon < 3.1)).toBe(true);
    });

    it('reads the points of the archive, and none of what Dawarich made of them', async () => {
        const { positions, failures, unrecognisedFiles } = await readDrop(archive());
        expect(failures).toEqual([]);
        expect(unrecognisedFiles).toBe(0);
        expect(positions.length).toBeGreaterThan(0);
        expect(positions.every((p) => p.segmentType === 'moving')).toBe(true);
    });

    it('counts a point once when both exports hold it', async () => {
        const once = await readDrop(fixtureEntries('dawarich'));
        const twice = await readDrop([
            ...fixtureEntries('dawarich'),
            ...geoJson().map((e) => ({ ...e, path: `again/${e.name}` })),
        ]);
        expect(twice.positions).toEqual(once.positions);
    });

    it('loses one damaged line, not the month around it', async () => {
        const month = [line(1741942800, '47.0'), '{"timestamp": 17419', line(1741942860, '47.003')];
        const { positions, failures } = await readDrop([
            entry('points/2025/2025-03.jsonl', month.join('\n')),
        ]);
        expect(failures).toEqual([]);
        expect(positions[0]).toMatchObject({ segmentType: 'moving', durationSeconds: 60 });
    });

    it('claims its own GPX and leaves it unread, so it never passes for Strava', async () => {
        const gpx = entry(
            'export_from_2025-03-01_to_2025-03-31.gpx',
            '<gpx><trk><trkseg><trkpt lat="47.0" lon="3.0"><time>2025-03-14T09:00:00Z</time></trkpt></trkseg></trk></gpx>'
        );
        const { matched } = await routeEntries([gpx]);
        expect([...matched.keys()].map((p) => p.id)).toEqual(['dawarich']);
        expect((await readDrop([gpx])).positions).toEqual([]);
    });

    it('leaves any other GeoJSON alone', async () => {
        const map = entry(
            'parks.json',
            '{"type":"FeatureCollection","features":[{"type":"Feature","properties":{"name":"A park"}}]}'
        );
        expect((await routeEntries([map])).matched.size).toBe(0);
    });
});
