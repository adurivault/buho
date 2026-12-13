/**
 * Reading the faceprints Photos keeps for each face it detected: the vector
 * its face model turned the face into, the one it groups faces into people
 * with. Faces that look alike have vectors that point the same way.
 *
 * Apple documents none of it. Read off a real library (Photos 10, macOS 26)
 * and Vision's own face model, which outputs 128 numbers and a confidence:
 * `ZDETECTEDFACEPRINT.ZDATA` starts with a 42-byte envelope — the magic
 * `0xFACE1111`, a version, the total length, an identifier — followed by one
 * or more 560-byte blocks. In a block, after 32 bytes of its own header, come
 * 128 little-endian float32s of length 1, then the confidence. A blob of two
 * blocks holds a second print of another kind, and some prints follow a
 * layout not worked out yet: only a block whose 128 numbers make a unit vector
 * is taken, so whatever else comes back as nothing rather than as noise.
 */

const MAGIC = 0xface1111;
/** The envelope before the first block. */
const ENVELOPE = 42;
const BLOCK = 560;
/** Where the vector starts in a block. */
const VECTOR_AT = 32;
export const FACEPRINT_DIMENSIONS = 128;

/** The unit vector a faceprint holds, or null if none can be read from it. */
export function decodeFaceprint(data: Uint8Array): Float32Array | null {
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    const starts: number[] = [];
    if (data.byteLength >= ENVELOPE + BLOCK && view.getUint32(0, true) === MAGIC) {
        for (let at = ENVELOPE; at + BLOCK <= data.byteLength; at += BLOCK) starts.push(at);
    } else if (data.byteLength === BLOCK) {
        starts.push(0);
    }
    for (const start of starts) {
        const vector = new Float32Array(FACEPRINT_DIMENSIONS);
        let squares = 0;
        let finite = true;
        for (let i = 0; i < FACEPRINT_DIMENSIONS; i++) {
            const value = view.getFloat32(start + VECTOR_AT + i * 4, true);
            if (!Number.isFinite(value)) {
                finite = false;
                break;
            }
            vector[i] = value;
            squares += value * value;
        }
        if (finite && Math.abs(Math.sqrt(squares) - 1) < 0.01) return vector;
    }
    return null;
}
