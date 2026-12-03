/**
 * Inflating a gzip member, with the platform's own decompressor.
 *
 * `DecompressionStream` ships in every browser Buho targets and costs no bundle
 * weight, which is what makes reading a Strava export — 350 gzipped `.fit` files
 * — free where pulling in a JS inflater would not be.
 */

/**
 * The inflated member, a piece at a time, as the decompressor hands it out.
 *
 * For members too large to want whole: an Arc month inflates to a hundred
 * megabytes or more, and its reader only ever needs the piece in front of it.
 */
export async function* gunzipChunks(bytes: Uint8Array): AsyncGenerator<Uint8Array> {
    const stream = new DecompressionStream('gzip');

    // Written and read at once: the stream buffers a fixed amount, so awaiting
    // the write before reading deadlocks on anything larger than that buffer.
    const writer = stream.writable.getWriter();
    // The DOM types insist a view be backed by an ArrayBuffer rather than by any
    // buffer-like; a Uint8Array off a zip member is declared as the latter, and
    // the two are the same thing at runtime.
    const pump = writer.write(bytes as unknown as BufferSource).then(() => writer.close());
    // A corrupt member rejects both sides; the read loop reports it, so the
    // write side's copy of the same error must not surface as unhandled.
    pump.catch(() => {});

    const reader = stream.readable.getReader();
    for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        yield value;
    }
    await pump;
}

/**
 * The whole inflated member at once. For the small ones: Strava's activity
 * files are a few hundred KB each, not archives.
 */
export async function gunzip(bytes: Uint8Array): Promise<Uint8Array> {
    const chunks: Uint8Array[] = [];
    let total = 0;
    for await (const chunk of gunzipChunks(bytes)) {
        chunks.push(chunk);
        total += chunk.length;
    }

    const out = new Uint8Array(total);
    let at = 0;
    for (const chunk of chunks) {
        out.set(chunk, at);
        at += chunk.length;
    }
    return out;
}
