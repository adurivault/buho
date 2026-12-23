// The path every import takes into DuckDB, with each table's real declaration:
// every column lands under its own name, and importing the same rows twice
// changes nothing. Imports accumulate, so that second half is all that stands
// between a second drop of an archive and a doubled table.
import { beforeEach, describe, expect, it } from 'vitest';
import { scalar, useHeadlessEngine } from './headless.testutil';
import { face, photo } from './photos.testutil';
import {
    GAIT_READINGS_TABLE,
    GOOGLE_ACTIVITY_TABLE,
    HEALTH_READINGS_TABLE,
    LOCATION_SEGMENTS_TABLE,
    MESSAGES_TABLE,
    PHOTOS_TABLE,
    PHOTO_FACES_TABLE,
    PLAYS_TABLE,
    STEP_PACKETS_TABLE,
    insertRows,
    query,
    type TableSpec,
} from './index';
import type { Play } from '#lib/types/play.ts';
import type { LocationSegment } from '#lib/types/positions.ts';
import type { GaitReading, StepPacket } from '#lib/types/steps.ts';
import type { HealthReading } from '#lib/types/health.ts';
import type { MessageRow } from '#lib/types/messages.ts';
import type { ActivityRow } from '#lib/types/googleActivity.ts';

useHeadlessEngine();

const play: Play = {
    source: 'spotify',
    timestamp: new Date(2024, 4, 1, 10, 0, 0),
    date: new Date(2024, 4, 1),
    msPlayed: 180000,
    trackName: 'Song',
    artistName: 'Artist',
    albumName: 'Album',
    trackUri: 'spotify:track:1',
    isrc: null,
    platform: 'ios',
    platformClean: 'iOS',
    country: 'FR',
    ipAddr: null,
    skipped: false,
    shuffle: null,
    offline: false,
    reasonStart: 'clickrow',
    reasonEnd: 'trackdone',
    episodeName: null,
    episodeShowName: null,
    episodeUri: null,
    incognitoMode: false,
    mediaType: 'track',
};

const segment: LocationSegment = {
    source: 'google-timeline',
    timestamp: '2024-05-01 10:00:00',
    date: '2024-05-01',
    endTimestamp: '2024-05-01 10:30:00',
    durationSeconds: 1800,
    lat: 48.85,
    lon: 2.35,
    segmentType: 'stationary',
    activityType: null,
    semanticType: 'Home',
    placeId: 'abc',
    distanceMeters: null,
    speedKmh: null,
    azimuthDegrees: null,
    altitudeMeters: null,
    heartRate: null,
    cadenceSpm: null,
};

const packet: StepPacket = {
    source: 'garmin',
    timestamp: '2024-05-01 10:15:00',
    date: '2024-05-01',
    startTimestamp: '2024-05-01 10:00:00',
    steps: 1200,
    activeSeconds: 600,
    spanSeconds: 900,
    distanceMeters: 950,
    calories: 40,
    cadenceSpm: 120,
    intensity: 2,
    runningSteps: 200,
    runningActiveSeconds: 60,
    worn: true,
};

const gaitReading: GaitReading = {
    source: 'apple-health',
    timestamp: '2024-05-01 10:02:00',
    date: '2024-05-01',
    metric: 'walking_speed',
    value: 4.7,
};

const reading: HealthReading = {
    source: 'garmin',
    timestamp: '2024-05-01 10:00:00',
    date: '2024-05-01',
    metric: 'heart_rate',
    value: 72,
};

const message: MessageRow = {
    network: 'whatsapp',
    timestamp: '2024-05-01 10:00:00',
    date: '2024-05-01',
    thread: 'Alex',
    contact: 'Alex',
    isGroup: false,
    sender: 'Alex',
    direction: 'received',
    msgType: 'text',
    mediaKind: 'none',
    text: 'Hello?',
    charCount: 6,
    wordCount: 1,
    emojiCount: 0,
    hasQuestion: true,
    reactionCount: 0,
    reactions: '',
    isUnsent: false,
    gapSeconds: null,
    replyDelaySeconds: null,
    isDoubleText: false,
    sessionId: 1,
    isSessionStart: true,
};

const activity: ActivityRow = {
    timestamp: '2024-05-01 10:00:00',
    date: '2024-05-01',
    service: 'youtube',
    action: 'watched',
    label: 'A video',
    secondary: 'A channel',
    secondaryUrl: null,
    targetId: 'vid1',
    url: 'https://www.youtube.com/watch?v=vid1',
    domain: null,
    origin: null,
    placeLat: null,
    placeLon: null,
    lat: null,
    lon: null,
    locSource: null,
    isAd: false,
};

/** One table under test. Built by `caseOf`, which checks the rows against its spec. */
interface Case {
    spec: Pick<TableSpec<never>, 'table' | 'schema' | 'rowId'>;
    table: string;
    /** Import the row, or several copies of it, as one drop. */
    drop: (copies?: number) => Promise<void>;
    /** Import the row again along with one that differs by something in the key. */
    dropWithAnother: () => Promise<void>;
    /** What the row is stored as, column by column. */
    record: Record<string, unknown>;
    /** Whether two identical rows in the *same* drop collapse: see `MESSAGES_TABLE`. */
    collapsesTwinsInDrop: boolean;
}

function caseOf<Row>(
    spec: TableSpec<Row>,
    row: Row,
    another: Partial<Row>,
    collapsesTwinsInDrop = true
): Case {
    return {
        spec,
        table: spec.table,
        drop: (copies = 1) =>
            insertRows(
                spec,
                Array.from({ length: copies }, () => row)
            ),
        dropWithAnother: () => insertRows(spec, [row, { ...row, ...another }]),
        record: spec.toRecord(row),
        collapsesTwinsInDrop,
    };
}

// The other row differs by who recorded it wherever a table is shared: the same
// second, the same words, the same place, and still two observations.
const CASES: Case[] = [
    caseOf(PLAYS_TABLE, play, { source: 'deezer' }),
    caseOf(LOCATION_SEGMENTS_TABLE, segment, { source: 'garmin' }),
    caseOf(STEP_PACKETS_TABLE, packet, { source: 'apple-health' }),
    caseOf(HEALTH_READINGS_TABLE, reading, { metric: 'stress' }),
    caseOf(GAIT_READINGS_TABLE, gaitReading, { metric: 'step_length' }),
    caseOf(MESSAGES_TABLE, message, { network: 'messenger' }, false),
    caseOf(GOOGLE_ACTIVITY_TABLE, activity, { timestamp: '2024-05-01 18:00:00' }),
    caseOf(
        PHOTOS_TABLE,
        photo('A', '2024-05-01 10:00:00', { durationSeconds: 2.5, scores: { overall: 0.5 } }),
        { uuid: 'B' }
    ),
    caseOf(PHOTO_FACES_TABLE, face('F1', 'A', { attributes: { age: 3 } }), { uuid: 'F2' }),
];

describe.each(CASES)(
    'importing into $table',
    ({ spec, table, drop, dropWithAnother, record, collapsesTwinsInDrop }) => {
        const count = () => scalar(`SELECT COUNT(*) AS n FROM ${table}`);

        beforeEach(async () => {
            await query(`DROP TABLE IF EXISTS ${table} CASCADE`);
        });

        it('lands every column under its own name', async () => {
            await drop();

            // Read back by position, a moment as the text it was given as.
            const definitions = spec.schema.split(', ').map((column) => column.split(' '));
            const cells = definitions
                .filter(([name]) => name in record)
                .map(([name, type]) =>
                    type === 'TIMESTAMP' || type === 'DATE' ? `CAST(${name} AS VARCHAR)` : name
                );
            const [stored] = await query<{ cells: string }>(
                `SELECT to_json([${cells.map((cell) => `to_json(${cell})`).join(', ')}]) AS cells FROM ${table}`
            );
            expect(JSON.parse(stored.cells)).toEqual(Object.values(record));
        });

        it('keeps one copy of a row imported twice', async () => {
            await drop();
            await drop();

            expect(await count()).toBe(1);
        });

        it('adds what a later import brings, next to what is stored', async () => {
            await drop();
            await dropWithAnother();

            expect(await count()).toBe(2);
            if (spec.rowId) {
                const ids = `SELECT COUNT(DISTINCT ${spec.rowId}) AS n FROM ${table}`;
                expect(await scalar(ids)).toBe(2);
            }
        });

        it('handles identical rows within one drop as the table intends', async () => {
            await drop(2);

            expect(await count()).toBe(collapsesTwinsInDrop ? 1 : 2);
        });

        it('leaves no staging table behind', async () => {
            await drop();

            const leftovers = await query(
                `SELECT table_name FROM duckdb_tables() WHERE table_name = '${table}_incoming'`
            );
            expect(leftovers).toHaveLength(0);
        });
    }
);
