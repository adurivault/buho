import { describe, expect, it } from 'vitest';
import { standing } from './scores';

describe('standing', () => {
    it('says top or bottom from the share scoring below', () => {
        expect(standing(0.97)).toBe('Top 3%');
        expect(standing(0.1)).toBe('Bottom 10%');
    });
});
