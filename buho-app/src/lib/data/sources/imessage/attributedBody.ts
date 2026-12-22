/**
 * The text of a message whose `text` column is empty.
 *
 * Since macOS Ventura and iOS 16, Messages often leaves `message.text` NULL and
 * keeps the body only in `attributedBody`: an `NSAttributedString` archived as
 * an Apple "typedstream". The format is a full object graph, but the string
 * itself sits right after the first `NSString` class name, behind a fixed
 * object header ending in `+` — the type code of a run of bytes — and a
 * typedstream integer giving their length:
 *
 *   … "NSString" 01 94 84 01 2B <length> <UTF-8 bytes> …
 *
 * The length is one byte when it fits in seven bits, else the tag 0x81 and
 * two little-endian bytes, or 0x82 and four. Everything after the string —
 * fonts, link ranges, mentions — is formatting, and left alone.
 */

const utf8 = new TextDecoder('utf-8', { fatal: false });

/** The class names the string can be archived under. */
const MARKERS = ['NSString', 'NSMutableString'].map((name) => new TextEncoder().encode(name));

/** How far past the class name the `+` may sit: its version and header. */
const HEADER_REACH = 16;

const TYPE_BYTES = 0x2b; // '+'
const TAG_INT16 = 0x81;
const TAG_INT32 = 0x82;

function indexOf(haystack: Uint8Array, needle: Uint8Array): number {
    const first = needle[0];
    const last = haystack.length - needle.length;
    outer: for (let i = 0; i <= last; i++) {
        if (haystack[i] !== first) continue;
        for (let j = 1; j < needle.length; j++) {
            if (haystack[i + j] !== needle[j]) continue outer;
        }
        return i;
    }
    return -1;
}

/** The message body inside an `attributedBody` blob, or null if none is found. */
export function decodeAttributedBody(blob: Uint8Array | null): string | null {
    if (!blob) return null;

    let at = -1;
    let marker: Uint8Array | null = null;
    for (const candidate of MARKERS) {
        const found = indexOf(blob, candidate);
        if (found >= 0 && (at < 0 || found < at)) {
            at = found;
            marker = candidate;
        }
    }
    if (!marker) return null;

    let i = at + marker.length;
    const reach = Math.min(blob.length, i + HEADER_REACH);
    while (i < reach && blob[i] !== TYPE_BYTES) i++;
    if (i >= reach) return null;
    i++;

    let length = blob[i++];
    if (length === TAG_INT16) {
        length = blob[i] | (blob[i + 1] << 8);
        i += 2;
    } else if (length === TAG_INT32) {
        length = (blob[i] | (blob[i + 1] << 8) | (blob[i + 2] << 16) | (blob[i + 3] << 24)) >>> 0;
        i += 4;
    } else if (length >= 0x80) {
        // Any other tag is not a length: this isn't the layout described above.
        return null;
    }

    if (length === undefined || i + length > blob.length) return null;
    return utf8.decode(blob.subarray(i, i + length));
}
