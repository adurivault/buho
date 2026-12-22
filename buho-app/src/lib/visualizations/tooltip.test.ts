import { describe, expect, it } from 'vitest';
import { placeTooltip } from './tooltip';

const host = {
    getBoundingClientRect: () => ({ left: 100, top: 50, width: 400, height: 300 }),
} as Element;
const at = (x: number, y: number) => ({ clientX: 100 + x, clientY: 50 + y }) as PointerEvent;

describe('placeTooltip', () => {
    it('sits below and to the right of the pointer', () => {
        expect(placeTooltip(at(40, 60), host)).toEqual({ x: 52, y: 72 });
    });

    it('turns to the other side where it would run off an edge', () => {
        const size = { width: 200, height: 60 };
        expect(placeTooltip(at(390, 290), host, size)).toEqual({ x: 178, y: 218 });
    });

    it('never starts outside the host', () => {
        expect(placeTooltip(at(150, 10), host, { width: 380 }).x).toBe(0);
    });

    it('may run below when no height is given', () => {
        expect(placeTooltip(at(40, 290), host).y).toBe(302);
    });
});
