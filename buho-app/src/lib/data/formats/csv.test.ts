import { describe, expect, it } from 'vitest';
import { createCsvReader, csvHeader, forEachCsvRow } from './csv';

const bytes = (text: string, size = text.length) => {
    const all = new TextEncoder().encode(text);
    const out: Uint8Array[] = [];
    for (let at = 0; at < all.length; at += size) out.push(all.subarray(at, at + size));
    return out;
};

const cells = (text: string, delimiter?: string) => {
    const rows: string[][] = [];
    const reader = createCsvReader((row) => rows.push(row), delimiter);
    reader.push(text);
    reader.end();
    return rows;
};

describe('createCsvReader', () => {
    it('cuts rows and cells, with or without a line break at the end', () => {
        expect(cells('a,b\n1,2\n')).toEqual([
            ['a', 'b'],
            ['1', '2'],
        ]);
        expect(cells('a,b\r\n1,\r\n\r\n,2')).toEqual([
            ['a', 'b'],
            ['1', ''],
            ['', '2'],
        ]);
    });

    it('leaves alone what is in quotes', () => {
        expect(cells('"Hello, ""you""","two\nlines",""\n5" nails,x')).toEqual([
            ['Hello, "you"', 'two\nlines', ''],
            ['5" nails', 'x'],
        ]);
    });

    it('takes another delimiter', () => {
        expect(cells('a;b,c', ';')).toEqual([['a', 'b,c']]);
    });

    it('reads the same rows wherever the text is cut', () => {
        const text = 'a,"b ""x"", y"\r\n"","é\nü",3\n';
        const whole = cells(text);
        for (let size = 1; size < text.length; size++) {
            const rows: string[][] = [];
            const reader = createCsvReader((row) => rows.push(row));
            for (let at = 0; at < text.length; at += size) reader.push(text.slice(at, at + size));
            reader.end();
            expect(rows).toEqual(whole);
        }
    });
});

describe('forEachCsvRow', () => {
    it('hands over the columns asked for, by name, in whatever order they come', async () => {
        const rows: object[] = [];
        const header = await forEachCsvRow(
            bytes('\uFEFFTitle,Junk,Artist\nÀ la mer,x,Someone\nShort\n', 3),
            ['Artist', 'Title', 'Album'],
            (row) => rows.push(row)
        );

        expect(header).toEqual(['Title', 'Junk', 'Artist']);
        expect(rows).toEqual([
            { Artist: 'Someone', Title: 'À la mer', Album: '' },
            { Artist: '', Title: 'Short', Album: '' },
        ]);
    });
});

it('reads the header off a head cut anywhere', () => {
    expect(csvHeader('\uFEFF"Title",Date\r\n"Some film","1/')).toEqual(['Title', 'Date']);
    expect(csvHeader('timestamp;bpm;sou', ';')).toEqual(['timestamp', 'bpm', 'sou']);
});
