import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { collect } from './inflate';
import { openZip } from './zip';

const text = async (chunks: AsyncIterable<Uint8Array>) =>
    new TextDecoder().decode(await collect(chunks));

async function zipped(
    files: Record<string, string>,
    compression: 'STORE' | 'DEFLATE'
): Promise<Blob> {
    const zip = new JSZip();
    for (const [path, content] of Object.entries(files)) zip.file(path, content);
    const bytes = await zip.generateAsync({ type: 'uint8array', compression });
    return new Blob([bytes as unknown as BlobPart]);
}

/** Little-endian fields, each written on the number of bytes it is given. */
function fields(...values: [value: number, bytes: number][]): Uint8Array {
    const out: number[] = [];
    for (const [value, bytes] of values) {
        let rest = BigInt(value);
        for (let i = 0; i < bytes; i++) {
            out.push(Number(rest & 0xffn));
            rest >>= 8n;
        }
    }
    return new Uint8Array(out);
}

/** A file too large to build: a few stretches of bytes, and zeros in between. */
function sparseFile(size: number, stretches: { at: number; bytes: Uint8Array }[]): Blob {
    return {
        size,
        slice: (from: number, to: number) => ({
            arrayBuffer: async () => {
                const end = Math.min(to, size);
                const out = new Uint8Array(end - from);
                for (const { at, bytes } of stretches) {
                    for (let i = 0; i < bytes.length; i++) {
                        const position = at + i - from;
                        if (position >= 0 && position < out.length) out[position] = bytes[i];
                    }
                }
                return out.buffer;
            },
        }),
    } as unknown as Blob;
}

describe('openZip', () => {
    it.each(['STORE', 'DEFLATE'] as const)('reads members packed with %s', async (compression) => {
        const long = 'une ligne assez longue — répétée\n'.repeat(5000);
        const members = await openZip(
            await zipped(
                { 'a/short.txt': 'hello', 'a/long.txt': long, 'empty.txt': '' },
                compression
            )
        );

        // The folder `a/` is in the directory too, and is no file.
        expect(members.map((m) => m.path)).toEqual(['a/short.txt', 'a/long.txt', 'empty.txt']);
        expect(await text(members[0].chunks())).toBe('hello');
        expect(await text(members[1].chunks())).toBe(long);
        expect(await text(members[2].chunks())).toBe('');
    });

    it('reads an accented name', async () => {
        const [member] = await openZip(await zipped({ 'Été/forêt.txt': 'x' }, 'STORE'));
        expect(member.path).toBe('Été/forêt.txt');
    });

    it('hands a zip inside a zip over as a file of its own', async () => {
        const inner = await zipped({ 'deep.txt': 'found' }, 'DEFLATE');
        const outer = new JSZip();
        outer.file('inner.zip', new Uint8Array(await inner.arrayBuffer()));
        const bytes = await outer.generateAsync({ type: 'uint8array' });

        const [member] = await openZip(new Blob([bytes as unknown as BlobPart]));
        const [deep] = await openZip(await member.blob());
        expect(await text(deep.chunks())).toBe('found');
    });

    it('can be stopped part-way through a file', async () => {
        const [member] = await openZip(await zipped({ 'a.txt': 'x'.repeat(500_000) }, 'DEFLATE'));
        for await (const chunk of member.chunks()) {
            expect(chunk.length).toBeGreaterThan(0);
            break;
        }
        // And read again from the start.
        expect((await collect(member.chunks())).length).toBe(500_000);
    });

    it('refuses what is not a zip', async () => {
        await expect(openZip(new Blob(['hello there']))).rejects.toThrow();
        await expect(openZip(new Blob([]))).rejects.toThrow();
    });

    /** Past 4 GB the positions no longer fit the classic fields. */
    it('reads a file lying beyond the fourth gigabyte', async () => {
        const name = new TextEncoder().encode('far.txt');
        const content = new TextEncoder().encode('far away');
        const at = 6 * 1024 ** 3;
        const FULL = 0xffffffff;

        const header = new Uint8Array([
            ...fields([0x04034b50, 4], [45, 2], [0, 2], [0, 2], [0, 4], [0, 4]),
            ...fields([content.length, 4], [content.length, 4], [name.length, 2], [0, 2]),
            ...name,
            ...content,
        ]);
        const extra = fields([1, 2], [8, 2], [at, 8]);
        const directory = new Uint8Array([
            ...fields([0x02014b50, 4], [45, 2], [45, 2], [0, 2], [0, 2], [0, 4], [0, 4]),
            ...fields([content.length, 4], [content.length, 4], [name.length, 2]),
            ...fields([extra.length, 2], [0, 2], [0, 2], [0, 2], [0, 4], [FULL, 4]),
            ...name,
            ...extra,
        ]);
        const directoryAt = at + header.length;
        const end64At = directoryAt + directory.length;
        const end = new Uint8Array([
            ...fields([0x06064b50, 4], [44, 8], [45, 2], [45, 2], [0, 4], [0, 4], [1, 8], [1, 8]),
            ...fields([directory.length, 8], [directoryAt, 8]),
            ...fields([0x07064b50, 4], [0, 4], [end64At, 8], [1, 4]),
            ...fields([0x06054b50, 4], [0, 2], [0, 2], [0xffff, 2], [0xffff, 2]),
            ...fields([FULL, 4], [FULL, 4], [0, 2]),
        ]);

        const [member] = await openZip(
            sparseFile(end64At + end.length, [
                { at, bytes: header },
                { at: directoryAt, bytes: directory },
                { at: end64At, bytes: end },
            ])
        );
        expect(member.path).toBe('far.txt');
        expect(await text(member.chunks())).toBe('far away');
    });
});
