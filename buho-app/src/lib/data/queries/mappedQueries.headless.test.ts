// Headless test of Spotify Mapped's reads against the real engine: each table is
// created from its own staging spec, and the fixtures are invented wall-clock
// strings, so nothing depends on the machine's timezone.
import { describe, it, expect, beforeEach } from 'vitest';
import { storeColumns, useHeadlessEngine } from '../db/headless.testutil';
import { GOOGLE_ACTIVITY_TABLE, MESSAGES_TABLE, PLAYS_TABLE } from '../db';
import { REPLAY_KIND } from '#lib/calendar/replay.ts';
import {
    getMappedActivity,
    getMappedMessages,
    getMappedPlays,
    getMappedSources,
} from './mappedQueries';

useHeadlessEngine();

const ms = (wallClock: string) => Date.parse(`${wallClock.replace(' ', 'T')}Z`);

beforeEach(async () => {
    await storeColumns(PLAYS_TABLE, [
        {
            timestamp: '2025-03-11 12:00:00',
            date: '2025-03-11',
            artist_name: 'Velvet Orchard',
            track_name: 'Low Tide',
            media_type: null,
        },
        {
            timestamp: '2025-03-10 08:00:00',
            date: '2025-03-10',
            artist_name: 'Amber Static',
            track_name: 'Paper Moon',
            media_type: 'track',
        },
        // A podcast's "artist" is its show.
        {
            timestamp: '2025-03-10 09:00:00',
            date: '2025-03-10',
            artist_name: 'Morning Talk',
            track_name: 'Episode 12',
            media_type: 'podcast',
        },
        {
            timestamp: '2025-03-10 10:00:00',
            date: '2025-03-10',
            artist_name: null,
            track_name: 'Untitled',
            media_type: 'track',
        },
    ]);
    await storeColumns(MESSAGES_TABLE, [
        {
            network: 'whatsapp',
            timestamp: '2025-03-10 09:30:00',
            date: '2025-03-10',
            thread: 'thread-1',
            contact: 'Sam Rivers',
            sender: 'Sam Rivers',
            direction: 'received',
            text: 'Lunch at noon?',
            media_kind: 'none',
        },
        {
            network: 'messenger',
            timestamp: '2025-03-10 09:00:00',
            date: '2025-03-10',
            thread: 'Weekend crew',
            contact: '',
            sender: 'Me',
            direction: 'sent',
            text: 'x'.repeat(200),
            media_kind: 'none',
        },
        {
            network: 'messenger',
            timestamp: '2025-03-10 10:00:00',
            date: '2025-03-10',
            thread: 'Weekend crew',
            contact: '',
            sender: 'Noa Hill',
            direction: 'received',
            text: null,
            media_kind: 'photo',
        },
    ]);
    await storeColumns(GOOGLE_ACTIVITY_TABLE, [
        {
            timestamp: '2025-03-10 11:00:00',
            date: '2025-03-10',
            service: 'search',
            action: 'searched',
            label: 'tide tables',
            secondary: null,
            act_id: 1,
        },
        // Maps logs a look for every pan: one per second is kept.
        {
            timestamp: '2025-03-10 11:05:00.200',
            date: '2025-03-10',
            service: 'maps',
            action: 'viewed',
            label: 'area',
            act_id: 2,
        },
        {
            timestamp: '2025-03-10 11:05:00.700',
            date: '2025-03-10',
            service: 'maps',
            action: 'viewed',
            label: 'area',
            act_id: 3,
        },
        {
            timestamp: '2025-03-10 11:10:00',
            date: '2025-03-10',
            service: 'youtube',
            action: 'watched',
            label: 'Harbour at dusk',
            secondary: 'Slow Films',
            act_id: 4,
        },
        {
            timestamp: '2025-03-10 11:20:00',
            date: '2025-03-10',
            service: 'google-news',
            action: 'other',
            label: 'Local news',
            act_id: 5,
        },
    ]);
});

describe('getMappedPlays', () => {
    it('reads every music play with an artist, oldest first, grouped by artist', async () => {
        const rows = await getMappedPlays();

        expect(rows.numRows).toBe(2);
        expect(Array.from(rows.ms, Number)).toEqual([
            ms('2025-03-10 08:00:00'),
            ms('2025-03-11 12:00:00'),
        ]);
        expect(Array.from(rows.group)).toEqual(['Amber Static', 'Velvet Orchard']);
        expect(Array.from(rows.kind)).toEqual([REPLAY_KIND.play, REPLAY_KIND.play]);
        expect(Array.from(rows.track)).toEqual(['Paper Moon', 'Low Tide']);
    });
});

describe('getMappedMessages', () => {
    it('reads every message, oldest first, by conversation and direction', async () => {
        const rows = await getMappedMessages();

        expect(rows.numRows).toBe(3);
        expect(Array.from(rows.ms, Number)).toEqual([
            ms('2025-03-10 09:00:00'),
            ms('2025-03-10 09:30:00'),
            ms('2025-03-10 10:00:00'),
        ]);
        // No contact: the thread's name.
        expect(Array.from(rows.group)).toEqual(['Weekend crew', 'Sam Rivers', 'Weekend crew']);
        expect(Array.from(rows.kind)).toEqual([
            REPLAY_KIND.sent,
            REPLAY_KIND.received,
            REPLAY_KIND.received,
        ]);
        // Who wrote it, only when it was not you.
        expect(Array.from(rows.sender)).toEqual([null, 'Sam Rivers', 'Noa Hill']);
        expect(Array.from(rows.network)).toEqual(['messenger', 'whatsapp', 'messenger']);
        expect(Array.from(rows.mediaKind)).toEqual([null, null, 'photo']);
    });

    it('cuts a long text short, with an ellipsis', async () => {
        const rows = await getMappedMessages();
        const text = rows.text[0]!;
        expect(text).toHaveLength(160);
        expect(text.endsWith('…')).toBe(true);
        expect(rows.text[1]).toBe('Lunch at noon?');
        expect(rows.text[2]).toBeNull();
    });
});

describe('getMappedActivity', () => {
    it('reads the activity by service, one per service and second, with its mark', async () => {
        const rows = await getMappedActivity();

        expect(Array.from(rows.group)).toEqual(['search', 'maps', 'youtube', 'google-news']);
        expect(Array.from(rows.kind)).toEqual([
            REPLAY_KIND.search,
            REPLAY_KIND.maps,
            REPLAY_KIND.youtube,
            REPLAY_KIND.activity,
        ]);
        expect(Array.from(rows.ms, Number)[1]).toBe(ms('2025-03-10 11:05:00.200'));
        expect(Array.from(rows.label)).toEqual([
            'tide tables',
            'area',
            'Harbour at dusk',
            'Local news',
        ]);
        expect(Array.from(rows.action)).toEqual(['searched', 'viewed', 'watched', 'other']);
        expect(rows.secondary[2]).toBe('Slow Films');
    });
});

describe('getMappedSources', () => {
    it('reads only the modules loaded', async () => {
        const sources = await getMappedSources({
            listening: false,
            positions: true,
            watching: false,
            messages: true,
            activity: false,
            steps: false,
            health: false,
            photos: false,
        });
        expect(sources.listening).toBeUndefined();
        expect(sources.activity).toBeUndefined();
        expect(sources.messages?.numRows).toBe(3);
    });
});
