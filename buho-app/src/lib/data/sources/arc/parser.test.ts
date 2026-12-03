// @vitest-environment node
import { gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { readDrop, routeEntries } from '../registry';
import { fixtureEntries } from '../fixtures.testutil';
import type { ImportEntry } from '../types';

/** The fixture month as Arc ships it, gzipped under its dated name. */
async function gzippedFixture(name = '2025-03.json.gz'): Promise<ImportEntry> {
    const [plain] = fixtureEntries('arc');
    const bytes = new Uint8Array(gzipSync(await plain.bytes()));
    return {
        path: `Monthly/${name}`,
        name,
        binary: true,
        // Routing skips an entry whose peek throws, so a peek would show up as
        // the file going unclaimed.
        peek: async () => {
            throw new Error('a .gz should be routed without a peek');
        },
        text: async () => {
            throw new Error('a .gz is read as bytes');
        },
        bytes: async () => bytes,
    };
}

describe('arcParser', () => {
    it('claims a dated .json.gz on its name alone', async () => {
        const day = await gzippedFixture('2025-03-14.json.gz');
        const month = await gzippedFixture();
        const { matched, unmatched } = await routeEntries([day, month]);
        expect([...matched.keys()].map((p) => p.id)).toEqual(['arc']);
        expect(unmatched).toEqual([]);
    });

    it('leaves an undated .json.gz alone', async () => {
        const { matched } = await routeEntries([await gzippedFixture('backup.json.gz')]);
        expect(matched.size).toBe(0);
    });

    it('reads the same rows gzipped or inflated', async () => {
        const plain = await readDrop(fixtureEntries('arc'));
        const gzipped = await readDrop([await gzippedFixture()]);
        expect(gzipped.failedParsers).toEqual([]);
        expect(gzipped.positions).toEqual(plain.positions);
    });

    /**
     * The fixture's day: a visit, a ride, a second visit — plus a fragment with
     * no duration and a trip Arc marked as bogus, which both stay out.
     */
    it('yields the visits and the ride between them', async () => {
        const { positions } = await readDrop(fixtureEntries('arc'));
        const stays = positions.filter((p) => p.segmentType === 'stationary');
        const ride = positions.filter((p) => p.segmentType === 'moving');

        expect(stays.map((s) => [s.timestamp, s.endTimestamp])).toEqual([
            ['2025-03-14 08:00:00', '2025-03-14 08:42:10'],
            ['2025-03-14 09:01:30', '2025-03-14 13:15:00'],
        ]);
        expect(ride.length).toBeGreaterThan(2);
        expect(new Set(ride.map((p) => p.activityType))).toEqual(new Set(['cycling']));
        expect(ride[0].timestamp).toBe('2025-03-14 08:42:10');
        expect(ride.at(-1)?.timestamp).toBe('2025-03-14 09:01:30');
        expect(positions.every((p) => p.source === 'arc')).toBe(true);
    });

    it('keeps reading past a file it cannot inflate', async () => {
        const broken: ImportEntry = {
            path: 'Monthly/2025-02.json.gz',
            name: '2025-02.json.gz',
            binary: true,
            peek: async () => '',
            text: async () => '',
            bytes: async () => new Uint8Array([0x1f, 0x8b, 0x08, 0x00, 0xde, 0xad]),
        };
        const { positions, failedParsers } = await readDrop([broken, await gzippedFixture()]);
        expect(failedParsers).toEqual([]);
        expect(positions.length).toBeGreaterThan(0);
    });
});
