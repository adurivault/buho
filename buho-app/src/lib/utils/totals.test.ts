import { expect, it } from 'vitest';
import { topTotal } from './totals';

const top = (rows: Array<[string | null, number]>) =>
    topTotal(
        rows,
        ([name]) => name,
        ([, value]) => value
    );

it('adds the rows of a name up before comparing', () => {
    expect(
        top([
            ['a', 3],
            ['b', 4],
            ['a', 2],
            [null, 90],
        ])
    ).toEqual({ name: 'a', value: 5 });
});

it('keeps the first on a tie, and has nobody without rows', () => {
    expect(
        top([
            ['a', 3],
            ['b', 3],
        ])
    ).toEqual({ name: 'a', value: 3 });
    expect(top([])).toBeNull();
});
