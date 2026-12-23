/**
 * Inflating compressed bytes, and the other way round, with the platform's own
 * (de)compressor.
 *
 * `DecompressionStream` ships in every browser Buho targets and costs no bundle
 * weight, which is what makes reading a Strava export — 350 gzipped `.fit` files
 * — free where pulling in a JS inflater would not be. It is also what lets a zip
 * of any size be read: only the piece in hand is ever in memory.
 */

/** Bytes arriving a piece at a time, from a file or off a decompressor. */
export type Chunks = AsyncIterable<Uint8Array> | Iterable<Uint8Array>;

/** What comes out of a (de)compressor fed `chunks`. Stopping early stops the reading too. */
async function* through(
    chunks: Chunks,
    stream: CompressionStream | DecompressionStream
): AsyncGenerator<Uint8Array> {
    // Written and read at once: the stream buffers a fixed amount, so awaiting
    // the writes before reading deadlocks on anything larger than that buffer.
    const writer = stream.writable.getWriter();
    const pump = (async () => {
        try {
            for await (const chunk of chunks) {
                // The DOM types insist a view be backed by an ArrayBuffer rather
                // than by any buffer-like; the two are the same thing at runtime.
                await writer.write(chunk as unknown as BufferSource);
            }
            await writer.close();
        } catch (error) {
            // The source failed: the read loop has to hear of it.
            await writer.abort(error).catch(() => {});
            throw error;
        }
    })();
    // Corrupt bytes reject both sides; the read loop reports it, so the write
    // side's copy of the same error must not surface as unhandled.
    pump.catch(() => {});

    const reader = stream.readable.getReader();
    let finished = false;
    try {
        for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            yield value;
        }
        finished = true;
        await pump;
    } finally {
        if (!finished) await reader.cancel().catch(() => {});
    }
}

/** The inflated bytes, a piece at a time. */
export const inflateChunks = (compressed: Chunks, format: CompressionFormat) =>
    through(compressed, new DecompressionStream(format));

/** The bytes gzipped, a piece at a time. */
export const gzipChunks = (chunks: Chunks) => through(chunks, new CompressionStream('gzip'));

/** Every piece as one array. */
export async function collect(chunks: Chunks): Promise<Uint8Array> {
    const parts: Uint8Array[] = [];
    let total = 0;
    for await (const chunk of chunks) {
        parts.push(chunk);
        total += chunk.length;
    }
    if (parts.length === 1) return parts[0];

    const out = new Uint8Array(total);
    let at = 0;
    for (const part of parts) {
        out.set(part, at);
        at += part.length;
    }
    return out;
}

/** A gzip member in pieces, for the ones too large to want whole. */
export const gunzipChunks = (compressed: Chunks) => inflateChunks(compressed, 'gzip');

/** A whole gzip member. For the small ones: Strava's files are a few hundred KB each. */
export const gunzip = (bytes: Uint8Array) => collect(gunzipChunks([bytes]));
