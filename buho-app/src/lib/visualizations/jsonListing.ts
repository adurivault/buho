/**
 * An export's JSON, laid out line by line for a guide to annotate.
 *
 * The guides print a record as the file spells it, so a reader can hold it up
 * against the file on their own disk. Each line knows its depth, its key, its
 * value as JSON prints it, whether a comma follows, and the few words of note
 * printed beside it; `JsonListing` draws them.
 */

/** How a value is drawn; `plain` is for a line written out as text, such as a folded entry. */
export type JsonTone = 'string' | 'number' | 'boolean' | 'null' | 'plain';

export interface RecordLine {
    /** Nesting depth: 0 for a field of the record itself. */
    indent?: number;
    /** The field name. Absent on a line that only opens or closes a block. */
    key?: string;
    /** As JSON prints it: `"text"`, `12`, `true`, `null`, or a bracket. */
    value: string;
    /** Left out for brackets. */
    tone?: JsonTone;
    /** Whether a comma follows. */
    comma?: boolean;
    /** A few words beside the line: what the field holds, or what this value means. */
    note?: string;
    /** In the file, but not what the guide follows: drawn faded. */
    muted?: boolean;
    /** A word before the note, set apart: "Hidden", "Read". */
    badge?: string;
    /** `accent` for the values the guide is about, `muted` for the others. */
    badgeTone?: 'accent' | 'muted';
}

/** A scalar as JSON prints it, with the tone it is drawn in. */
export function jsonScalar(value: unknown): { value: string; tone: JsonTone } {
    if (value === null || value === undefined) return { value: 'null', tone: 'null' };
    if (typeof value === 'boolean') return { value: String(value), tone: 'boolean' };
    if (typeof value === 'number') return { value: String(value), tone: 'number' };
    return { value: JSON.stringify(String(value)), tone: 'string' };
}

/**
 * Any JSON value as lines, objects and arrays opened and closed the way
 * `JSON.stringify(value, null, 4)` lays them out, every comma decided.
 */
export function jsonLines(
    value: unknown,
    options: { key?: string; indent?: number; comma?: boolean } = {}
): RecordLine[] {
    const { key, indent = 0, comma = false } = options;
    if (value !== null && typeof value === 'object') {
        const isArray = Array.isArray(value);
        const entries: Array<[string | undefined, unknown]> = isArray
            ? (value as unknown[]).map((item) => [undefined, item])
            : Object.entries(value as Record<string, unknown>);
        const [open, close] = isArray ? ['[', ']'] : ['{', '}'];
        if (entries.length === 0) return [{ indent, key, value: `${open}${close}`, comma }];
        return [
            { indent, key, value: open, comma: false },
            ...entries.flatMap(([childKey, child], index) =>
                jsonLines(child, {
                    key: childKey,
                    indent: indent + 1,
                    comma: index < entries.length - 1,
                })
            ),
            { indent, value: close, comma },
        ];
    }
    return [{ indent, key, ...jsonScalar(value), comma }];
}

/** The same lines, a note beside each key that has one, the first time it comes up. */
export function annotate(lines: RecordLine[], notes: Record<string, string>): RecordLine[] {
    const said = new Set<string>();
    return lines.map((line) => {
        if (!line.key || !notes[line.key] || said.has(line.key)) return line;
        said.add(line.key);
        return { ...line, note: notes[line.key] };
    });
}
