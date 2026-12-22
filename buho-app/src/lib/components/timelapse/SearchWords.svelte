<script lang="ts">
    /**
     * The words of the searches: each has its place for the whole film, and
     * lights up on the days it is looked for, larger the more often.
     */
    import { RollingTally, type DayTallies } from '#lib/calendar/tally.ts';
    import { plural } from '#lib/utils/format.ts';
    import { ease, placeWords, type Frame } from '#lib/visualizations/timelapseBoard.ts';
    import BoardCanvas, { type Pen } from './BoardCanvas.svelte';

    interface Props {
        words: DayTallies;
        firstMs: number;
        count: number;
        window: number;
        frame: Frame;
    }

    let { words, firstMs, count, window: counted, frame }: Props = $props();

    const EASE_MS = 320;
    const SMALLEST = 9.5;

    const tally = $derived(new RollingTally(words, firstMs, counted, count));

    interface Slot {
        name: number;
        x: number;
        y: number;
        /** Its size at its highest count. */
        size: number;
        width: number;
    }
    let slots: Slot[] = [];
    let laid: { tally: RollingTally; width: number; height: number } | null = null;
    let shown = new Float64Array(0);

    function layOut({ ctx, width, height, font }: Pen) {
        const order = Array.from(tally.peaks, (_, name) => name).sort(
            (a, b) => tally.peaks[b] - tally.peaks[a]
        );
        const largest = Math.max(15, Math.min(width / 7, height / 6));
        const sized = order.map((name) => {
            const size = Math.max(SMALLEST, largest * Math.sqrt(tally.peaks[name] / tally.peak));
            ctx.font = font(size, 600);
            return { name, size, width: ctx.measureText(words.labels[name]).width };
        });
        const places = placeWords(
            sized.map((word) => ({ width: word.width + 7, height: word.size * 1.12 })),
            width,
            height
        );
        slots = sized.flatMap((word, k) => (places[k] ? [{ ...word, ...places[k] }] : []));
        laid = { tally, width, height };
    }

    function paint(pen: Pen, now: Frame) {
        const { ctx, width, height, font, muted, peak } = pen;
        if (laid?.tally !== tally || laid.width !== width || laid.height !== height) layOut(pen);
        if (shown.length !== words.labels.length) shown = new Float64Array(words.labels.length);
        tally.seek(Math.floor(now.index));
        ctx.textAlign = 'center';
        for (const { name, x, y, size } of slots) {
            const share = tally.peaks[name] > 0 ? tally.totals[name] / tally.peaks[name] : 0;
            shown[name] = ease(shown[name], Math.sqrt(share), now.dt, EASE_MS);
            const lit = shown[name];
            const px = Math.max(SMALLEST * 0.8, size * (0.55 + 0.45 * lit));
            ctx.font = font(px, 600);
            ctx.globalAlpha = 0.13;
            ctx.fillStyle = muted;
            ctx.fillText(words.labels[name], x, y);
            if (lit < 0.03) continue;
            ctx.globalAlpha = Math.min(1, 0.35 + 0.65 * lit) * Math.min(1, lit * 5);
            ctx.fillStyle = peak('activity');
            ctx.fillText(words.labels[name], x, y);
        }
        ctx.globalAlpha = 1;
    }

    function tip(x: number, y: number): string | null {
        const slot = slots.find(
            (one) => Math.abs(one.x - x) <= one.width / 2 && Math.abs(one.y - y) <= one.size / 2
        );
        if (!slot) return null;
        const value = tally.totals[slot.name];
        return `${words.labels[slot.name]}\n${value.toLocaleString()} ${plural(value, 'search', 'searches')}`;
    }
</script>

<BoardCanvas {frame} {paint} {tip} label="The words searched for most over the days counted" />
