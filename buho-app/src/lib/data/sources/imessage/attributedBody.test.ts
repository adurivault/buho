// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { decodeAttributedBody } from './attributedBody';
import { attributedBody } from './chatDb.testutil';

describe('decodeAttributedBody', () => {
    it('reads a short body behind a one-byte length', () => {
        expect(decodeAttributedBody(attributedBody('See you at 8'))).toBe('See you at 8');
    });

    it('reads multi-byte characters by their byte length', () => {
        const text = 'Ça marche 👍🏽 — à demain';
        expect(decodeAttributedBody(attributedBody(text))).toBe(text);
    });

    it('reads a two-byte length after the 0x81 tag', () => {
        const text = 'a'.repeat(300);
        const blob = attributedBody(text);
        expect(blob).toContain(0x81);
        expect(decodeAttributedBody(blob)).toBe(text);
    });

    it('reads a four-byte length after the 0x82 tag', () => {
        const text = 'long '.repeat(14_000);
        expect(decodeAttributedBody(attributedBody(text))).toBe(text);
    });

    it('reads a string archived as NSMutableString', () => {
        expect(decodeAttributedBody(attributedBody('mutable', 'NSMutableString'))).toBe('mutable');
    });

    it('gives up on blobs that do not hold the layout', () => {
        expect(decodeAttributedBody(null)).toBeNull();
        expect(decodeAttributedBody(new Uint8Array([1, 2, 3]))).toBeNull();
        expect(
            decodeAttributedBody(new TextEncoder().encode('NSString without a header'))
        ).toBeNull();
        // Truncated: the length promises more bytes than the blob holds.
        const blob = attributedBody('cut short');
        const end = Buffer.from(blob).indexOf('cut short') + 4;
        expect(decodeAttributedBody(blob.subarray(0, end))).toBeNull();
    });
});
