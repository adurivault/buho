import { describe, expect, it } from 'vitest';
import { pieces } from './jsonItems';
import { forEachLine } from './lines';

const TEXT = 'première ligne\nsecond — line\n\nlast';

/** The text cut every `size` bytes, wherever that falls. */
function cut(text: string, size: number): Uint8Array[] {
    const bytes = new TextEncoder().encode(text);
    const out: Uint8Array[] = [];
    for (let at = 0; at < bytes.length; at += size) out.push(bytes.subarray(at, at + size));
    return out;
}

describe('forEachLine', () => {
    it('splits lines across pieces, multi-byte characters included', async () => {
        const lines: string[] = [];
        await forEachLine(cut(TEXT, 3), (line) => void lines.push(line));
        expect(lines).toEqual(['première ligne', 'second — line', '', 'last']);
    });

    it('waits for each line before the next', async () => {
        const seen: string[] = [];
        await forEachLine(pieces(new TextEncoder().encode('a\nb\n')), async (line) => {
            seen.push(`start ${line}`);
            await Promise.resolve();
            seen.push(`end ${line}`);
        });
        expect(seen).toEqual(['start a', 'end a', 'start b', 'end b']);
    });
});
