import { describe, expect, it } from 'vitest';
import { isSourceOf, mainSource, type GuideSource } from './guideSources';

const source = (id: string): GuideSource => ({
    id,
    label: id,
    title: id,
    seoTitle: id,
    description: id,
    about: id,
});
const SOURCES = [source('first'), source('second'), source('third')];

describe('mainSource', () => {
    it('opens on the first source before anything is loaded', () => {
        expect(mainSource(SOURCES, [])).toBe('first');
    });

    it('opens on the source with the most rows, ignoring sources without a guide', () => {
        expect(
            mainSource(SOURCES, [
                { source: 'first', rows: 10 },
                { source: 'third', rows: 400 },
                { source: 'elsewhere', rows: 9_000 },
            ])
        ).toBe('third');
    });

    it('knows its sources', () => {
        expect(isSourceOf(SOURCES, 'second')).toBe(true);
        expect(isSourceOf(SOURCES, 'elsewhere')).toBe(false);
    });
});
