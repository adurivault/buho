import type { Chunks } from './inflate';

/**
 * CSV files, read a piece at a time and by the name of their columns.
 *
 * Exports add and reorder columns from one year to the next, so a reader asks
 * for the ones it wants by name and is told nothing about the rest.
 */

export interface CsvOptions {
    /** What stands between two cells: a comma unless said otherwise. */
    delimiter?: string;
}

/** Bytes read between two pauses: small enough that the progress bar still paints. */
const YIELD_EVERY_BYTES = 8 * 1024 * 1024;

const yieldToBrowser = () => new Promise((resolve) => setTimeout(resolve, 0));

/**
 * Cuts a text into rows of cells. A cell in quotes holds whatever it likes,
 * line breaks and delimiters included, with its own quotes doubled.
 */
export function createCsvReader(onRow: (cells: string[]) => void, delimiter = ',') {
    let row: string[] = [];
    let cell = '';
    let quoted = false;
    /** A quote inside quotes, at the end of a piece: the next character says what it was. */
    let pending = false;
    let any = false;

    const endCell = () => {
        row.push(cell);
        cell = '';
    };
    const endRow = () => {
        if (cell.endsWith('\r')) cell = cell.slice(0, -1);
        endCell();
        // A blank line is no row.
        if (row.length > 1 || row[0] !== '') onRow(row);
        row = [];
        any = false;
    };

    return {
        push(text: string): void {
            let from = 0;
            for (let i = 0; i < text.length; i++) {
                const char = text[i];
                if (pending) {
                    pending = false;
                    if (char === '"') {
                        cell += '"';
                        from = i + 1;
                        continue;
                    }
                    quoted = false;
                    from = i;
                }
                if (quoted) {
                    if (char !== '"') continue;
                    cell += text.slice(from, i);
                    from = i + 1;
                    pending = true;
                } else if (char === '"' && cell === '' && from === i) {
                    quoted = true;
                    any = true;
                    from = i + 1;
                } else if (char === delimiter) {
                    cell += text.slice(from, i);
                    from = i + 1;
                    any = true;
                    endCell();
                } else if (char === '\n') {
                    cell += text.slice(from, i);
                    from = i + 1;
                    endRow();
                }
            }
            if (!pending) cell += text.slice(from);
            if (cell) any = true;
        },
        end(): void {
            if (any || row.length > 0) endRow();
        },
    };
}

/** A row's cells by column name, '' for a column the file does not have. */
export type CsvRow<Column extends string> = Record<Column, string>;

/** Call `onRow` with the cells of every row, the header's included, of a file read a piece at a time. */
export async function forEachCsvLine(
    chunks: Chunks,
    onRow: (cells: string[]) => void,
    { delimiter }: CsvOptions = {}
): Promise<void> {
    const reader = createCsvReader(onRow, delimiter);
    const decoder = new TextDecoder('utf-8');
    let sinceYield = 0;
    for await (const chunk of chunks) {
        reader.push(decoder.decode(chunk, { stream: true }));
        sinceYield += chunk.length;
        if (sinceYield >= YIELD_EVERY_BYTES) {
            sinceYield = 0;
            await yieldToBrowser();
        }
    }
    reader.push(decoder.decode());
    reader.end();
}

/**
 * Call `onRow` for every row of a CSV file, with the columns asked for.
 *
 * @returns the names the file's header does have, to tell a file that is not the
 * one expected from one that is empty.
 */
export async function forEachCsvRow<Column extends string>(
    chunks: Chunks,
    columns: readonly Column[],
    onRow: (row: CsvRow<Column>) => void,
    options?: CsvOptions
): Promise<string[]> {
    let header: string[] | null = null;
    let places: [Column, number][] = [];
    const read = (cells: string[]) => {
        if (header === null) {
            // A byte-order mark is not part of the first column's name.
            header = cells.map((name) => name.replace(/^\uFEFF/, '').trim());
            places = columns.map((column) => [column, header!.indexOf(column)]);
            return;
        }
        const row = {} as CsvRow<Column>;
        for (const [column, place] of places) row[column] = cells[place]?.trim() ?? '';
        onRow(row);
    };
    await forEachCsvLine(chunks, read, options);
    return header ?? [];
}

/** The names of a CSV's columns, from its first characters. */
export function csvHeader(head: string, delimiter = ','): string[] {
    const line = head.replace(/^\uFEFF/, '').split(/\r?\n/, 1)[0];
    return line.split(delimiter).map((name) => name.trim().replace(/^"|"$/g, ''));
}
