/**
 * Reading a JSON export one item at a time, for the ones that are a single long
 * list: Arc's `timelineItems`, the `features` of Dawarich's GeoJSON, a Takeout's
 * `MyActivity.json`.
 *
 * A month of Arc inflates to a hundred megabytes or more, almost all of it the
 * samples inside each item. `JSON.parse` on the whole of it would hold the text
 * and every sample as an object at once, and do that again for every month in
 * the drop. Each item is self-contained, so this cuts them out of the byte
 * stream and parses them one by one: only the item in hand is ever an object.
 * An export nested deeper than one list is walked by `jsonBytes.ts` instead.
 *
 * The cut is made on the JSON's structure, never on its layout. Arc
 * pretty-prints its exports today, and nothing here depends on that.
 */

import type { Chunks } from './inflate';

const QUOTE = 0x22;
const BACKSLASH = 0x5c;
const OPEN_OBJECT = 0x7b;
const CLOSE_OBJECT = 0x7d;
const OPEN_ARRAY = 0x5b;
const CLOSE_ARRAY = 0x5d;

/** How much to read between two chances for the page to paint. */
const YIELD_EVERY_BYTES = 8 * 1024 * 1024;

const yieldToBrowser = () => new Promise((resolve) => setTimeout(resolve, 0));

function concat(parts: Uint8Array[]): Uint8Array {
    if (parts.length === 1) return parts[0];
    let total = 0;
    for (const part of parts) total += part.length;
    const out = new Uint8Array(total);
    let at = 0;
    for (const part of parts) {
        out.set(part, at);
        at += part.length;
    }
    return out;
}

/** A file already in memory is read in pieces, so the page can paint between them. */
const PIECE_BYTES = 4 * 1024 * 1024;

export function* pieces(bytes: Uint8Array): Generator<Uint8Array> {
    for (let at = 0; at < bytes.length; at += PIECE_BYTES) {
        yield bytes.subarray(at, at + PIECE_BYTES);
    }
}

/**
 * Call `onItem` with every object of the root array, or, when the root is an
 * object, of the arrays directly under it — in an Arc export, that is
 * `timelineItems` and nothing else.
 *
 * An item that does not parse is skipped rather than failing the file: one
 * damaged stretch should not cost the rest of the month.
 */
export async function forEachJsonItem(
    chunks: Chunks,
    onItem: (item: unknown) => void
): Promise<void> {
    const decoder = new TextDecoder('utf-8');
    let depth = 0;
    let inString = false;
    let escaped = false;
    /** Inside the root array, or an array that is a member of the root object. */
    let inItems = false;
    /** How deep the items are: 1 in a root array, 2 in one under a root object. */
    let itemDepth = 2;
    /** The pieces of the item being cut out, across chunk boundaries. */
    let parts: Uint8Array[] | null = null;
    let sinceYield = 0;

    const emit = (bytes: Uint8Array) => {
        let item: unknown;
        try {
            item = JSON.parse(decoder.decode(bytes));
        } catch {
            return;
        }
        onItem(item);
    };

    for await (const chunk of chunks) {
        // Where the item in progress starts in this chunk: 0 when it began in
        // an earlier one.
        let itemStart = 0;

        for (let i = 0; i < chunk.length; i++) {
            const byte = chunk[i];
            if (inString) {
                if (escaped) escaped = false;
                else if (byte === BACKSLASH) escaped = true;
                else if (byte === QUOTE) inString = false;
                continue;
            }
            if (byte === QUOTE) {
                inString = true;
            } else if (byte === OPEN_OBJECT || byte === OPEN_ARRAY) {
                if (inItems && depth === itemDepth && byte === OPEN_OBJECT) {
                    parts = [];
                    itemStart = i;
                }
                if (depth === 0 && byte === OPEN_ARRAY) itemDepth = 1;
                if (depth === itemDepth - 1 && byte === OPEN_ARRAY) inItems = true;
                depth++;
            } else if (byte === CLOSE_OBJECT || byte === CLOSE_ARRAY) {
                depth--;
                if (parts && depth === itemDepth) {
                    parts.push(chunk.subarray(itemStart, i + 1));
                    emit(concat(parts));
                    parts = null;
                }
                if (depth === itemDepth - 1) inItems = false;
            }
        }

        if (parts) parts.push(chunk.subarray(itemStart));

        sinceYield += chunk.length;
        if (sinceYield >= YIELD_EVERY_BYTES) {
            sinceYield = 0;
            await yieldToBrowser();
        }
    }
}
