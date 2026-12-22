/**
 * Reading a JSON document straight from its bytes, one slice at a time.
 *
 * `JSON.parse(await entry.text())` holds the whole file twice — once as a
 * string, once as objects — and a string has a ceiling: around half a gigabyte
 * in Chrome, which one file can reach when an export doesn't split itself (a
 * heavy Telegram account's `result.json`). This walks the structure over the
 * raw bytes instead and hands `JSON.parse` only the slices a parser asks for,
 * so nothing larger than one of them ever becomes a string.
 *
 * Working on bytes is safe because every byte JSON's grammar cares about is
 * ASCII, and UTF-8 never uses an ASCII byte inside a multi-byte character: a
 * quote or a brace found by value is always a real one.
 *
 * It is a cursor, not a validator: it trusts its input to be JSON and throws on
 * the first byte it can't place.
 */

const QUOTE = 0x22;
const BACKSLASH = 0x5c;
const COMMA = 0x2c;
const COLON = 0x3a;
const OPEN_OBJECT = 0x7b;
const CLOSE_OBJECT = 0x7d;
const OPEN_ARRAY = 0x5b;
const CLOSE_ARRAY = 0x5d;

/** A value's bytes, `end` exclusive. */
export interface JsonSpan {
    start: number;
    end: number;
}

/** One member of an object: its key, and where its value lies. */
export interface JsonMember extends JsonSpan {
    key: string;
}

function isSpace(byte: number): boolean {
    return byte === 0x20 || byte === 0x0a || byte === 0x0d || byte === 0x09;
}

export class JsonBytes {
    private readonly decoder = new TextDecoder('utf-8');

    constructor(readonly bytes: Uint8Array) {}

    /** Where the root value starts, past a byte-order mark and whitespace. */
    root(): number {
        const { bytes } = this;
        const bom = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;
        return this.skipSpace(bom ? 3 : 0);
    }

    isObject(at: number): boolean {
        return this.bytes[at] === OPEN_OBJECT;
    }

    isArray(at: number): boolean {
        return this.bytes[at] === OPEN_ARRAY;
    }

    /** One value, parsed. Only ever handed a slice, never the whole file. */
    parse<T = unknown>(span: JsonSpan): T {
        return JSON.parse(this.decoder.decode(this.bytes.subarray(span.start, span.end))) as T;
    }

    /** The members of the object starting at `at`, in file order. */
    *members(at: number): Generator<JsonMember> {
        this.expect(at, OPEN_OBJECT);
        let i = this.skipSpace(at + 1);
        if (this.bytes[i] === CLOSE_OBJECT) return;
        for (;;) {
            this.expect(i, QUOTE);
            const keyEnd = this.endOfString(i);
            const key = this.parse<string>({ start: i, end: keyEnd });
            i = this.skipSpace(keyEnd);
            this.expect(i, COLON);
            const start = this.skipSpace(i + 1);
            const end = this.endOfValue(start);
            yield { key, start, end };
            i = this.skipSpace(end);
            if (this.bytes[i] === COMMA) {
                i = this.skipSpace(i + 1);
                continue;
            }
            this.expect(i, CLOSE_OBJECT);
            return;
        }
    }

    /** The elements of the array starting at `at`, in file order. */
    *elements(at: number): Generator<JsonSpan> {
        this.expect(at, OPEN_ARRAY);
        let i = this.skipSpace(at + 1);
        if (this.bytes[i] === CLOSE_ARRAY) return;
        for (;;) {
            const end = this.endOfValue(i);
            yield { start: i, end };
            i = this.skipSpace(end);
            if (this.bytes[i] === COMMA) {
                i = this.skipSpace(i + 1);
                continue;
            }
            this.expect(i, CLOSE_ARRAY);
            return;
        }
    }

    private skipSpace(at: number): number {
        const { bytes } = this;
        let i = at;
        while (i < bytes.length && isSpace(bytes[i])) i++;
        return i;
    }

    private expect(at: number, byte: number): void {
        if (this.bytes[at] !== byte) {
            throw new SyntaxError(`Expected "${String.fromCharCode(byte)}" at byte ${at}`);
        }
    }

    /**
     * Past the closing quote of the string opening at `at`.
     *
     * Strings are most of a message export's bytes, so the search for the next
     * quote is left to the engine's native `indexOf` rather than a loop here; a
     * quote preceded by an odd run of backslashes is escaped, and skipped.
     */
    private endOfString(at: number): number {
        const { bytes } = this;
        let from = at + 1;
        for (;;) {
            const quote = bytes.indexOf(QUOTE, from);
            if (quote < 0) throw new SyntaxError(`Unterminated string at byte ${at}`);
            let backslashes = 0;
            for (let k = quote - 1; k > at && bytes[k] === BACKSLASH; k--) backslashes++;
            if (backslashes % 2 === 0) return quote + 1;
            from = quote + 1;
        }
    }

    /** Past the end of the value starting at `at`, whatever its type. */
    private endOfValue(at: number): number {
        const { bytes } = this;
        const first = bytes[at];
        if (first === QUOTE) return this.endOfString(at);

        if (first === OPEN_OBJECT || first === OPEN_ARRAY) {
            let depth = 0;
            let i = at;
            while (i < bytes.length) {
                const byte = bytes[i];
                if (byte === QUOTE) {
                    i = this.endOfString(i);
                    continue;
                }
                if (byte === OPEN_OBJECT || byte === OPEN_ARRAY) depth++;
                else if (byte === CLOSE_OBJECT || byte === CLOSE_ARRAY) {
                    depth--;
                    if (depth === 0) return i + 1;
                }
                i++;
            }
            throw new SyntaxError(`Unterminated value at byte ${at}`);
        }

        // A number, `true`, `false` or `null`: runs to the next delimiter.
        let i = at;
        while (
            i < bytes.length &&
            !isSpace(bytes[i]) &&
            bytes[i] !== COMMA &&
            bytes[i] !== CLOSE_OBJECT &&
            bytes[i] !== CLOSE_ARRAY
        ) {
            i++;
        }
        if (i === at) throw new SyntaxError(`Expected a value at byte ${at}`);
        return i;
    }
}
