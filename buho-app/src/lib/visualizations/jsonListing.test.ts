import { describe, expect, it } from 'vitest';
import { jsonLines, jsonScalar } from './jsonListing';

describe('jsonScalar', () => {
    it('prints each kind of value as JSON does', () => {
        expect(jsonScalar('geo:1,2')).toEqual({ value: '"geo:1,2"', tone: 'string' });
        expect(jsonScalar(3600)).toEqual({ value: '3600', tone: 'number' });
        expect(jsonScalar(false)).toEqual({ value: 'false', tone: 'boolean' });
        expect(jsonScalar(null)).toEqual({ value: 'null', tone: 'null' });
        expect(jsonScalar('say "hi"').value).toBe('"say \\"hi\\""');
    });
});

describe('jsonLines', () => {
    it('opens and closes every object and array, a level deeper each time', () => {
        const lines = jsonLines({ a: 1, b: { c: [true] } });
        expect(lines.map((line) => [line.indent, line.key ?? '', line.value])).toEqual([
            [0, '', '{'],
            [1, 'a', '1'],
            [1, 'b', '{'],
            [2, 'c', '['],
            [3, '', 'true'],
            [2, '', ']'],
            [1, '', '}'],
            [0, '', '}'],
        ]);
    });

    it('puts a comma after every member but the last of its block', () => {
        const lines = jsonLines({ a: 1, b: 2, c: { d: 3 } }, { comma: true });
        expect(lines.map((line) => line.comma)).toEqual([
            false, // {
            true, // a
            true, // b
            false, // c: {
            false, // d
            false, // }
            true, // the record's own closing brace, followed by another record
        ]);
    });

    it('closes an empty block on the line that opens it', () => {
        expect(jsonLines({ a: {} })[1]).toEqual({ indent: 1, key: 'a', value: '{}', comma: false });
    });
});
