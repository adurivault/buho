import { createCsvReader, csvHeader, forEachCsvLine } from '#lib/data/formats/csv.ts';
import type { HealthReading } from '#lib/types/health.ts';
import { nearestOffset, readerOffset } from '../timeZones';
import { chunksOf, type ImportEntry, type ParsedRows, type SourceParser } from '../types';
import {
    PERIOD_COLUMNS,
    periodOf,
    reading,
    readStamp,
    seriesOf,
    stretchesOf,
    type Period,
    type PeriodRow,
} from './periods';

/**
 * An Oura ring's export: a zip of some forty spreadsheets, most of them scores a
 * day. Two are read, the nights and the heart rate.
 *
 * The steps are left out: the export has one figure a day for them, and nothing
 * of when they were taken.
 */

const NIGHTS = /^sleepmodel\b.*\.csv$/i;
const HEART_RATE = /^heartrate\b.*\.csv$/i;

/**
 * Call `onRow` for every row of one of the export's files.
 *
 * They are cut with semicolons, and not quite regularly: a whole row can come
 * inside quotes, and a row can lack its first cells, the ones left being the last.
 */
async function forEachRow<Column extends string>(
    entry: ImportEntry,
    columns: readonly Column[],
    onRow: (row: Record<Column, string>) => void
): Promise<void> {
    let header: string[] | null = null;
    const read = (cells: string[]) => {
        if (cells.length === 1 && cells[0].includes(';')) {
            const inner = createCsvReader(read, ';');
            inner.push(cells[0]);
            inner.end();
            return;
        }
        if (header === null) {
            header = cells.map((name) => name.replace(/^\uFEFF/, '').trim());
            return;
        }
        const missing = header.length - cells.length;
        const row = {} as Record<Column, string>;
        for (const column of columns) {
            const place = header.indexOf(column);
            row[column] = place < 0 ? '' : (cells[place - missing]?.trim() ?? '');
        }
        onRow(row);
    };
    await forEachCsvLine(chunksOf(entry), read, { delimiter: ';' });
}

export const ouraParser: SourceParser = {
    id: 'oura',

    match(entry: ImportEntry, peek: string): number {
        const has = (column: string) => csvHeader(peek, ';').includes(column);
        if (NIGHTS.test(entry.name)) return has('bedtime_start') ? 1 : 0;
        return HEART_RATE.test(entry.name) && has('bpm') ? 1 : 0;
    },

    async parse(entries: ImportEntry[]): Promise<ParsedRows> {
        const periods: Period[] = [];
        const pulse: { ms: number; bpm: number }[] = [];
        for (const entry of entries) {
            if (NIGHTS.test(entry.name)) {
                await forEachRow(entry, PERIOD_COLUMNS, (row: PeriodRow) => {
                    const period = periodOf(row);
                    if (period) periods.push(period);
                });
            } else {
                await forEachRow(entry, ['timestamp', 'bpm'], ({ timestamp, bpm }) => {
                    const at = readStamp(timestamp);
                    if (at && Number(bpm) > 0) pulse.push({ ms: at.ms, bpm: Number(bpm) });
                });
            }
        }

        // The heart rate is written on UTC and the nights with the offset they were
        // slept at, which is the itinerary the rest is read against. Every one of
        // them on UTC says the offsets were lost, not that the ring never left
        // Greenwich.
        const offsets = periods.map(({ startMs, offset }) => ({ ms: startMs, offset }));
        const offsetAt = nearestOffset(
            offsets.some(({ offset }) => offset !== 0) ? offsets : [],
            readerOffset
        );

        const health: HealthReading[] = pulse.map(({ ms, bpm }) =>
            reading(ms, 'heart_rate', bpm, offsetAt)
        );
        for (const { row } of periods) {
            for (const one of seriesOf(row.hrv, 'hrv_rmssd', offsetAt)) health.push(one);
            // The file of the heart rate has the nights' too, when it is there.
            if (pulse.length > 0) continue;
            for (const one of seriesOf(row.heart_rate, 'heart_rate', offsetAt)) health.push(one);
        }
        return { health, sleep: periods.flatMap((period) => stretchesOf(period, offsetAt)) };
    },
};
