// What a query gives back, on the real engine: the app reads its numbers and its
// lists as they come, so every way DuckDB has of counting must arrive as a plain
// JavaScript number.
import { describe, expect, it } from 'vitest';
import { useHeadlessEngine } from './headless.testutil';
import { countRows, createTable, deleteBy, dropTable, query, queryColumnar } from './client';

useHeadlessEngine();

const NUMBERS = `
    count(*) AS row_count,
    SUM(x) AS int_sum,
    SUM(x / 2.0) AS half_sum,
    AVG(x) AS mean,
    0.25 AS literal,
    CAST(3000000000 AS BIGINT) AS big
    FROM (VALUES (1), (2), (3)) AS t(x)`;

describe('query', () => {
    it('names columns in camelCase and gives every number as a number', async () => {
        expect(await query(`SELECT ${NUMBERS}`)).toEqual([
            { rowCount: 3, intSum: 6, halfSum: 3, mean: 2, literal: 0.25, big: 3_000_000_000 },
        ]);
    });

    it('gives lists as arrays, and keeps a NULL apart from a zero', async () => {
        const [row] = await query(
            `SELECT ['a', NULL] AS names, [1::BIGINT, 2] AS counts, []::VARCHAR[] AS none, NULL::BIGINT AS missing`
        );

        expect(row).toEqual({ names: ['a', null], counts: [1, 2], none: [], missing: null });
    });

    it('binds values instead of writing them into the statement', async () => {
        const name = `it's; DROP TABLE plays`;

        expect(await query('SELECT ? AS name', [name])).toEqual([{ name }]);
    });
});

describe('queryColumnar', () => {
    it('gives each column whole, its integers as numbers too', async () => {
        const { numRows, columns } = await queryColumnar(
            `SELECT CAST(x AS BIGINT) AS ms, x / 2 AS half, 'n' || x AS name
             FROM (VALUES (1), (2)) AS t(x)`
        );

        expect(numRows).toBe(2);
        expect(Array.from(columns.ms)).toEqual([1, 2]);
        expect(Array.from(columns.half)).toEqual([0.5, 1]);
        expect(Array.from(columns.name)).toEqual(['n1', 'n2']);
    });
});

describe('identifiers', () => {
    it.each(['invalid-name', '123starts_with_number', 'has spaces', 'DROP TABLE users;--'])(
        'refuses %s as a table or a column',
        async (name) => {
            await expect(createTable(name, 'id INTEGER')).rejects.toThrow('Invalid table name');
            await expect(dropTable(name)).rejects.toThrow('Invalid table name');
            await expect(countRows(name)).rejects.toThrow('Invalid table name');
            await expect(deleteBy('plays', name, 'x')).rejects.toThrow('Invalid column name');
        }
    );
});
