import { describe, expect, it } from 'vitest';
import { codeLabel, codeText, faceCrop, initials } from './faces';

describe('faceCrop', () => {
    it('flips Photos’ bottom-left origin and frames the face with room around it', () => {
        // A face a tenth of the longer side wide, a quarter in from the left
        // and a quarter down from the top.
        expect(faceCrop({ centerX: 0.25, centerY: 0.75, size: 0.1 }, 400, 300, 2)).toEqual({
            x: 60,
            y: 35,
            side: 80,
        });
    });

    it('stays inside the image near an edge', () => {
        const crop = faceCrop({ centerX: 0.02, centerY: 0.99, size: 0.1 }, 400, 300, 2);
        expect(crop).toEqual({ x: 0, y: 0, side: 80 });
    });

    it('never asks for more than the image has', () => {
        expect(faceCrop({ centerX: 0.5, centerY: 0.5, size: 0.9 }, 400, 300).side).toBe(300);
    });
});

describe('initials', () => {
    it('takes the first and last names’ first letters', () => {
        expect(initials('Alex Example')).toBe('AE');
        expect(initials('sam')).toBe('S');
        expect(initials('Jean Paul Example')).toBe('JE');
        expect(initials('  ')).toBe('');
    });
});

describe('codeText', () => {
    it('says the word where it is known, the number where not', () => {
        expect(codeText('gender', 1)).toBe('Male');
        expect(codeText('eyes', '1')).toBe('Closed');
        expect(codeText('facial_hair', 4)).toBe('Code 4');
        expect(codeText('skin_tone', 2)).toBe('Code 2');
        expect(codeLabel('skin_tone', 2)).toBeNull();
        expect(codeText('face_mask', 0)).toBe('No');
    });
});
