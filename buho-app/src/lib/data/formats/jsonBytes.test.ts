import { describe, it, expect } from 'vitest';
import { JsonBytes } from './jsonBytes';

const walker = (text: string) => new JsonBytes(new TextEncoder().encode(text));

/** Every member of the root object, each value parsed on its own. */
function rootMembers(text: string): Record<string, unknown> {
    const json = walker(text);
    const out: Record<string, unknown> = {};
    for (const member of json.members(json.root())) out[member.key] = json.parse(member);
    return out;
}

describe('JsonBytes', () => {
    it('reads each member of an object, whatever its type', () => {
        const value = {
            text: 'plain',
            number: -12.5e3,
            yes: true,
            no: false,
            nothing: null,
            list: [1, [2, 3], { four: 4 }],
            nested: { deeper: { deepest: [] } },
            empty: {},
        };
        expect(rootMembers(JSON.stringify(value))).toEqual(value);
        // Pretty-printed, as Telegram writes it.
        expect(rootMembers(JSON.stringify(value, null, 1))).toEqual(value);
    });

    it('is not fooled by structure inside strings', () => {
        const value = {
            braces: '} ] { [ , :',
            quotes: 'she said "hi" \\" and left',
            backslashes: 'ends with a backslash \\',
            after: 'still read',
        };
        expect(rootMembers(JSON.stringify(value))).toEqual(value);
    });

    it('keeps multi-byte characters whole', () => {
        const value = { emoji: '🎲👍🏽', accents: 'Zoé, Ångström, 日本語' };
        expect(rootMembers(JSON.stringify(value))).toEqual(value);
    });

    it('walks the elements of an array one at a time', () => {
        const json = walker('  [ {"a": 1}, "two", 3, [4], {} ]  ');
        const root = json.root();
        expect(json.isArray(root)).toBe(true);
        expect([...json.elements(root)].map((span) => json.parse(span))).toEqual([
            { a: 1 },
            'two',
            3,
            [4],
            {},
        ]);
    });

    it('handles empty containers', () => {
        const json = walker('{ "list": [ ], "object": { } }');
        const [list, object] = [...json.members(json.root())];
        expect([...json.elements(list.start)]).toEqual([]);
        expect([...json.members(object.start)]).toEqual([]);
    });

    it('skips a byte-order mark', () => {
        const bytes = new Uint8Array([0xef, 0xbb, 0xbf, ...new TextEncoder().encode('{"a":1}')]);
        const json = new JsonBytes(bytes);
        expect(json.isObject(json.root())).toBe(true);
        expect([...json.members(json.root())].map((m) => m.key)).toEqual(['a']);
    });

    it('throws on a file that breaks off', () => {
        const json = walker('{"chats": {"list": [{"messages": [{"id": 1}, {"id": 2');
        expect(() => [...json.members(json.root())]).toThrow(SyntaxError);
    });
});
