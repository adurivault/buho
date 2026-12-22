import { expect, it } from 'vitest';
import { formatKm, percent, plural } from './format';

const n = (value: number) => value.toLocaleString();

it('rounds a share, keeping a decimal under ten percent and never showing a small one as nothing', () => {
    expect(percent(0.374)).toBe(`${n(37)}%`);
    expect(percent(0.042)).toBe(`${n(4.2)}%`);
    expect(percent(0.0001)).toBe(`<${n(0.1)}%`);
    expect(percent(0)).toBe(`${n(0)}%`);
});

it('reads kilometres at the scale they come in', () => {
    expect(formatKm(3.26)).toBe(`${n(3.3)} km`);
    expect(formatKm(38_981.2)).toBe(`${n(38_981)} km`);
});

it('gives a count its word, the plural while it is unknown', () => {
    expect(plural(1, 'entry', 'entries')).toBe('entry');
    expect(plural(0, 'day')).toBe('days');
    expect(plural(undefined, 'day')).toBe('days');
});
