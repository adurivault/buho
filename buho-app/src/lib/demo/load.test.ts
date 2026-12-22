import { expect, it } from 'vitest';
import { DATA_MODULES } from '#lib/data/modules.ts';
import { BUILDERS } from './load';

it('builds a sample for exactly the modules that offer one', () => {
    const offered = DATA_MODULES.filter((module) => module.hasDemo).map((module) => module.id);
    expect(Object.keys(BUILDERS).sort()).toEqual(offered.sort());
});
