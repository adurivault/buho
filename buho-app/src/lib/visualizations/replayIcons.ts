/**
 * The replay's pictograms — a message's bubble each way, a track's note, and
 * a search, a YouTube video, a Maps look-up and a spark for any other Google
 * service — and the soft halo a moving dot carries, drawn once into a small
 * atlas for deck.gl's IconLayer. Spotify Mapped draws its marks from it too,
 * a message as a smaller, lighter bubble (`chat-*`): its marks stay on the map,
 * thousands of them, where the replay's come and go.
 * They are masks: only their shape is drawn here, and the layer paints each one
 * in its own colour.
 *
 * The layout is pure, so the layer's binary icon attribute can be written
 * without the canvas; only `drawReplayIconAtlas` needs a DOM.
 */

export const REPLAY_ICONS = [
    'bubble-sent',
    'bubble-received',
    'note',
    'search',
    'youtube',
    'maps',
    'spark',
    'chat-sent',
    'chat-received',
    'halo',
] as const;
export type ReplayIcon = (typeof REPLAY_ICONS)[number];

interface IconFrame {
    x: number;
    y: number;
    width: number;
    height: number;
    mask: true;
}

// Drawn large and shown at about 10 px, so they stay sharp on dense screens.
const BUBBLE = { width: 56, height: 40 };
const GLYPH = { width: 48, height: 48 };
// Blank between cells, so the texture's filtering does not bleed one into the next.
const GAP = 4;

/** Where each pictogram sits in the atlas, as the IconLayer's `iconMapping` wants it. */
export const REPLAY_ICON_MAPPING: Record<ReplayIcon, IconFrame> = (() => {
    const mapping = {} as Record<ReplayIcon, IconFrame>;
    let x = 0;
    for (const icon of REPLAY_ICONS) {
        const { width, height } = icon.startsWith('bubble') ? BUBBLE : GLYPH;
        mapping[icon] = { x, y: 0, width, height, mask: true };
        x += width + GAP;
    }
    return mapping;
})();

export const ATLAS_WIDTH = Object.values(REPLAY_ICON_MAPPING).reduce(
    (right, frame) => Math.max(right, frame.x + frame.width),
    0
);
export const ATLAS_HEIGHT = Math.max(BUBBLE.height, GLYPH.height);

/** Floats per icon in the IconLayer's `getIcon` attribute. */
export const ICON_DEF_SIZE = 7;

/**
 * The IconLayer's per-instance icon attribute for `icon`: offset from the
 * anchor (none: each pictogram is centred on its point), its frame in the
 * atlas, and the mask flag. What the layer would work out from `getIcon` and
 * the mapping, written directly so the attribute can be binary.
 */
export function iconDef(icon: ReplayIcon): Float32Array {
    const { x, y, width, height } = REPLAY_ICON_MAPPING[icon];
    return Float32Array.from([0, 0, x, y, width, height, 1]);
}

/** Draw every pictogram into a fresh canvas, shapes only. */
export function drawReplayIconAtlas(): HTMLCanvasElement {
    const canvas = document.createElement('canvas');
    canvas.width = ATLAS_WIDTH;
    canvas.height = ATLAS_HEIGHT;
    const ctx = canvas.getContext('2d');
    if (!ctx) return canvas;
    // A mask: the layer keeps the alpha and brings its own colour.
    ctx.fillStyle = '#fff';
    ctx.strokeStyle = '#fff';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    for (const icon of REPLAY_ICONS) {
        const frame = REPLAY_ICON_MAPPING[icon];
        ctx.save();
        ctx.translate(frame.x, frame.y);
        draw[icon](ctx, frame.width);
        ctx.restore();
    }
    return canvas;
}

/** A chat bubble with its tail at the bottom, on the side it points from. */
function bubble(ctx: CanvasRenderingContext2D, width: number, tailLeft: boolean) {
    const side = (x: number) => (tailLeft ? x : width - x);
    ctx.beginPath();
    ctx.roundRect(2, 2, width - 4, 28, 10);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(side(10), 24);
    ctx.lineTo(side(3), 38);
    ctx.lineTo(side(24), 28);
    ctx.closePath();
    ctx.fill();
}

/**
 * A message on Spotify Mapped: a bubble no bigger than the other pictograms'
 * ink, in a square cell like theirs, its tail on the side it is written from.
 */
function chat(ctx: CanvasRenderingContext2D, tailLeft: boolean) {
    const side = (x: number) => (tailLeft ? x : GLYPH.width - x);
    ctx.beginPath();
    ctx.roundRect(8, 13, 32, 19, 7);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(side(12), 29);
    ctx.lineTo(side(9), 37);
    ctx.lineTo(side(21), 31);
    ctx.closePath();
    ctx.fill();
}

const draw: Record<ReplayIcon, (ctx: CanvasRenderingContext2D, width: number) => void> = {
    // Sent leaves to the right of the spot, so its tail points back left at it;
    // received lands to the left, its tail pointing right.
    'bubble-sent': (ctx, width) => bubble(ctx, width, true),
    'bubble-received': (ctx, width) => bubble(ctx, width, false),
    // An eighth note: a tilted head, its stem and a flag.
    note: (ctx) => {
        ctx.beginPath();
        ctx.ellipse(17, 36, 8.5, 6.5, -0.4, 0, 2 * Math.PI);
        ctx.fill();
        ctx.lineWidth = 4.5;
        ctx.beginPath();
        ctx.moveTo(24.5, 34);
        ctx.lineTo(24.5, 6);
        ctx.quadraticCurveTo(27, 14, 34, 17);
        ctx.quadraticCurveTo(39, 20, 35, 28);
        ctx.stroke();
    },
    search: (ctx) => {
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.arc(20, 20, 12, 0, 2 * Math.PI);
        ctx.stroke();
        ctx.lineWidth = 7;
        ctx.beginPath();
        ctx.moveTo(29, 29);
        ctx.lineTo(42, 42);
        ctx.stroke();
    },
    youtube: (ctx) => {
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(14, 9);
        ctx.lineTo(41, 24);
        ctx.lineTo(14, 39);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
    },
    maps: (ctx) => {
        ctx.beginPath();
        ctx.arc(24, 18, 14, 0.8 * Math.PI, 0.2 * Math.PI);
        ctx.lineTo(24, 46);
        ctx.closePath();
        // The hole, as its own subpath.
        ctx.moveTo(29.5, 18);
        ctx.arc(24, 18, 5.5, 0, 2 * Math.PI, true);
        ctx.fill('evenodd');
    },
    // A chat app's way round: yours on the right, its tail bottom right.
    'chat-sent': (ctx) => chat(ctx, false),
    'chat-received': (ctx) => chat(ctx, true),
    // Four short strokes on the diagonals, round an empty centre.
    spark: (ctx) => {
        ctx.lineWidth = 6;
        ctx.beginPath();
        for (const [sx, sy] of [
            [1, 1],
            [-1, 1],
            [-1, -1],
            [1, -1],
        ]) {
            ctx.moveTo(24 + sx * 7, 24 + sy * 7);
            ctx.lineTo(24 + sx * 17, 24 + sy * 17);
        }
        ctx.stroke();
    },
    // Opaque at the centre, gone at the edge, falling off fast: a glow, not a disc.
    halo: (ctx, width) => {
        const r = width / 2;
        const glow = ctx.createRadialGradient(r, r, 0, r, r, r);
        glow.addColorStop(0, '#fff');
        glow.addColorStop(0.25, 'rgba(255, 255, 255, 0.45)');
        glow.addColorStop(1, 'rgba(255, 255, 255, 0)');
        ctx.fillStyle = glow;
        ctx.fillRect(0, 0, width, width);
    },
};
