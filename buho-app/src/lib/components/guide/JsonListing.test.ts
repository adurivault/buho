import { render, screen } from '@testing-library/svelte';
import { describe, expect, it } from 'vitest';
import JsonListing from './JsonListing.svelte';

const codeLines = (group: HTMLElement) =>
    [...group.querySelectorAll('code')].map((code) => code.textContent);

describe('JsonListing', () => {
    it('prints JSON members with quoted keys and their commas', () => {
        render(JsonListing, {
            label: 'A record',
            lines: [
                { value: '{' },
                { indent: 1, key: 'ms_played', value: '1200', tone: 'number', comma: true },
                { indent: 1, key: 'shuffle', value: 'false', tone: 'boolean' },
                { value: '}' },
            ],
        });
        expect(codeLines(screen.getByRole('group', { name: 'A record' }))).toEqual([
            '{',
            '  "ms_played": 1200,',
            '  "shuffle": false',
            '}',
        ]);
    });

    it('prints a row as sqlite3 -line does: names padded, no commas', () => {
        render(JsonListing, {
            label: 'A row',
            syntax: 'sqlite',
            lines: [
                { value: 'ZASSET', tone: 'plain', note: 'The table' },
                { indent: 1, key: 'ZKIND', value: '0', tone: 'number', comma: true },
                { indent: 1, key: 'ZDATECREATED', value: '712345678', tone: 'number' },
            ],
        });
        expect(codeLines(screen.getByRole('group', { name: 'A row' }))).toEqual([
            'ZASSET',
            '  ZKIND        = 0',
            '  ZDATECREATED = 712345678',
        ]);
        expect(screen.getByText('The table')).toBeInTheDocument();
    });
});
