import type { Chunks } from './inflate';

/** Bytes read between two pauses: small enough that the progress bar still paints. */
const YIELD_EVERY_BYTES = 8 * 1024 * 1024;

const yieldToBrowser = () => new Promise((resolve) => setTimeout(resolve, 0));

/**
 * Call `onLine` for every line of a UTF-8 text read a piece at a time, so a file
 * of hundreds of megabytes is never held as one string.
 *
 * `onLine` may return a promise, which is waited for before the next line.
 */
export async function forEachLine(
    chunks: Chunks,
    onLine: (line: string) => void | Promise<void>
): Promise<void> {
    const decoder = new TextDecoder('utf-8');
    let carry = '';
    let sinceYield = 0;

    const consume = async (text: string) => {
        let from = 0;
        for (let nl = text.indexOf('\n'); nl >= 0; nl = text.indexOf('\n', from)) {
            const pending = onLine(text.slice(from, nl));
            if (pending) await pending;
            from = nl + 1;
        }
        carry = text.slice(from);
    };

    for await (const chunk of chunks) {
        await consume(carry + decoder.decode(chunk, { stream: true }));
        sinceYield += chunk.length;
        if (sinceYield >= YIELD_EVERY_BYTES) {
            sinceYield = 0;
            await yieldToBrowser();
        }
    }
    carry += decoder.decode();
    if (carry) await onLine(carry);
}
