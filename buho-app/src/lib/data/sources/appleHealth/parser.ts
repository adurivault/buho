import type { HealthReading } from '#lib/types/health.ts';
import type { SleepStretch } from '#lib/types/sleep.ts';
import type { GaitReading, StepPacket } from '#lib/types/steps.ts';
import { forEachLine } from '#lib/data/formats/lines.ts';
import { chunksOf, type ImportEntry, type ParsedRows, type SourceParser } from '../types';
import { createScanner, rowsFromScan } from './records';

/** The head of the file, enough to hold the DTD's version comment. */
const SNIFF_LENGTH = 4096;

/**
 * Apple Health's "Export All Health Data": a zip holding `export.xml`, and next
 * to it `export_cda.xml` — the same vital signs restated as a medical record,
 * left alone.
 *
 * Read for the steps module: the phone's step counts, years of them before any
 * watch, and the gait readings it takes while you walk. For the health module:
 * what an Apple Watch measures of the heart and the breathing, and the nights.
 * Everything else in the file is either another app's copy of its own data (see
 * `records.ts`) or not read yet.
 */
export const appleHealthParser: SourceParser = {
    id: 'apple-health',

    match(entry: ImportEntry): number {
        // Routed on the name, which is Apple's own.
        return entry.name === 'export.xml' ? 1 : 0;
    },

    async parse(entries: ImportEntry[]): Promise<ParsedRows> {
        const steps: StepPacket[] = [];
        const gait: GaitReading[] = [];
        const health: HealthReading[] = [];
        const sleep: SleepStretch[] = [];
        const readerZone = Intl.DateTimeFormat().resolvedOptions().timeZone;

        for (const entry of entries) {
            // Another export's file of the same name: nothing to read.
            const head = await entry.peek(SNIFF_LENGTH);
            if (!head.includes('<!DOCTYPE HealthData')) continue;

            const scanner = createScanner();
            await forEachLine(chunksOf(entry), scanner.line);
            const rows = rowsFromScan(scanner.result(), readerZone);
            for (const packet of rows.steps) steps.push(packet);
            for (const reading of rows.gait) gait.push(reading);
            for (const reading of rows.health) health.push(reading);
            for (const stretch of rows.sleep) sleep.push(stretch);
        }

        return { steps, gait, health, sleep };
    },
};
