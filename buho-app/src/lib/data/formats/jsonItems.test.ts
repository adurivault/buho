import { describe, expect, it } from 'vitest';
import { forEachJsonItem } from './jsonItems';

const encode = (text: string) => new TextEncoder().encode(text);

/** Every item the reader cuts out of `text`, fed `size` bytes at a time. */
async function itemsOf(text: string, size = Infinity): Promise<unknown[]> {
    const bytes = encode(text);
    const chunks: Uint8Array[] = [];
    const step = Number.isFinite(size) ? size : bytes.length;
    for (let at = 0; at < bytes.length; at += step) chunks.push(bytes.subarray(at, at + step));
    const items: unknown[] = [];
    await forEachJsonItem(chunks, (item) => items.push(item));
    return items;
}

describe('forEachJsonItem', () => {
    const doc = JSON.stringify({
        timelineItems: [
            { itemId: 'a', samples: [{ date: 'x' }, { date: 'y' }], center: { latitude: 1 } },
            { itemId: 'b', note: 'a "quoted" {brace} and ]bracket[ in a string \\' },
            { itemId: 'c', samples: [] },
        ],
    });

    it('cuts out each item whole', async () => {
        expect(await itemsOf(doc)).toEqual(JSON.parse(doc).timelineItems);
    });

    it('cuts the items out of a list with nothing around it', async () => {
        const list = '[ {"title": "a", "products": [{"id": 1}]}, {"title": "]"} ]';
        for (const size of [1, 5, Infinity]) {
            expect(await itemsOf(list, size)).toEqual(JSON.parse(list));
        }
    });

    /**
     * A decompressor hands out pieces of whatever size it likes, so an item —
     * or an escape inside a string — can straddle any two of them.
     */
    it('reads the same items whatever the pieces it is fed', async () => {
        const expected = JSON.parse(doc).timelineItems;
        for (const size of [1, 2, 3, 7, 64]) {
            expect(await itemsOf(doc, size)).toEqual(expected);
        }
    });

    it('does not depend on the layout', async () => {
        const pretty = JSON.stringify(JSON.parse(doc), null, 2).replace(/": /g, '" : ');
        expect(await itemsOf(pretty)).toEqual(JSON.parse(doc).timelineItems);
    });

    it('decodes text that straddles two pieces', async () => {
        const text = JSON.stringify({ timelineItems: [{ place: 'Café Zoë — 東京' }] });
        expect(await itemsOf(text, 1)).toEqual([{ place: 'Café Zoë — 東京' }]);
    });

    it('skips an item that does not parse, and keeps the rest', async () => {
        const broken = '{"timelineItems": [{"itemId": "a"}, {"itemId": tru}, {"itemId": "c"}]}';
        expect(await itemsOf(broken)).toEqual([{ itemId: 'a' }, { itemId: 'c' }]);
    });

    it('takes nothing from objects outside the root arrays', async () => {
        const other = '{"meta": {"x": {"y": 1}}, "timelineItems": [{"itemId": "a"}]}';
        expect(await itemsOf(other)).toEqual([{ itemId: 'a' }]);
    });
});
