import { describe, expect, it } from 'vitest';
import { openedBucket, standing } from './scores';

describe('openedBucket', () => {
    it('gives the small counts a slice each and the large ones wider slices, up high', () => {
        expect(openedBucket(NaN)).toBe('Not counted');
        expect(openedBucket(0)).toBe('Never');
        expect(openedBucket(1)).toBe('Once');
        expect(openedBucket(3)).toBe('3 times');
        expect(openedBucket(7)).toBe('6 to 9 times');
        expect(openedBucket(25)).toBe('20 to 29 times');
        expect(openedBucket(61)).toBe('50 times or more');
    });
});

describe('standing', () => {
    it('says top or bottom from the share scoring below', () => {
        expect(standing(0.97)).toBe('Top 3%');
        expect(standing(0.1)).toBe('Bottom 10%');
    });
});
