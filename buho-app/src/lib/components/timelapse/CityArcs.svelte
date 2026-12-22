<script lang="ts">
    /**
     * The towns the days began in, a dot each as large as its nights over the
     * days counted, and an arc from one to the next for each move between two
     * mornings. The arc of the day itself lights up.
     */
    import { RollingTally, type DayTallies } from '#lib/calendar/tally.ts';
    import { plural } from '#lib/utils/format.ts';
    import { cityMoves, ease, type Frame } from '#lib/visualizations/timelapseBoard.ts';
    import BoardCanvas, { LABEL_PX, type Pen } from './BoardCanvas.svelte';

    interface Props {
        cities: DayTallies;
        firstMs: number;
        count: number;
        window: number;
        frame: Frame;
    }

    let { cities, firstMs, count, window: counted, frame }: Props = $props();

    const KEEP = 8;
    const MOVE_MS = 260;
    const FLASH_MS = 700;

    const laid = $derived(cityMoves(cities, KEEP));
    /** The rows: the named towns, and one for all the others where there are any. */
    const names = $derived(
        cities.labels.length > laid.labels.length ? [...laid.labels, 'Elsewhere'] : laid.labels
    );
    const nights = $derived(new RollingTally(laid.nights, firstMs, counted, count, names.length));
    const moves = $derived(
        new RollingTally(laid.moves, firstMs, counted, count, laid.pairs.length)
    );

    let radii = new Float64Array(0);
    let widths = new Float64Array(0);
    let flashes = new Float64Array(0);
    let here = -1;
    let size = { width: 0, height: 0 };

    function paint(
        { ctx, width, height, font, ink, muted, grid, surface, fill, peak }: Pen,
        now: Frame
    ) {
        size = { width, height };
        if (radii.length !== names.length) radii = new Float64Array(names.length);
        if (widths.length !== laid.pairs.length) {
            widths = new Float64Array(laid.pairs.length);
            flashes = new Float64Array(laid.pairs.length);
        }
        const day = Math.floor(now.index);
        nights.seek(day);
        moves.seek(day);
        const { dt } = now;
        const pitch = height / names.length;
        const x = width * 0.52;
        const largest = Math.min(pitch * 0.62, 15);
        const yOf = (row: number) => (row + 0.5) * pitch;

        ctx.strokeStyle = grid;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x, yOf(0));
        ctx.lineTo(x, yOf(names.length - 1));
        ctx.stroke();

        for (let k = 0; k < flashes.length; k++) flashes[k] = ease(flashes[k], 0, dt, FLASH_MS);
        if (dt > 0 && dt < Infinity) moves.today((pair) => (flashes[pair] = 1));
        ctx.lineCap = 'round';
        laid.pairs.forEach(([from, to], pair) => {
            const value = moves.totals[pair];
            const target = value > 0 ? 1 + 5 * Math.sqrt(value / moves.peak) : 0;
            widths[pair] = ease(widths[pair], target, dt, MOVE_MS);
            if (widths[pair] < 0.05) return;
            const ry = (Math.abs(to - from) * pitch) / 2;
            // The way there swings a little wider than the way back.
            const rx = Math.min(width - x - 6, 14 + ry * (to > from ? 0.85 : 0.7));
            ctx.beginPath();
            ctx.ellipse(x, (yOf(from) + yOf(to)) / 2, rx, ry, 0, -Math.PI / 2, Math.PI / 2);
            ctx.strokeStyle = flashes[pair] > 0.1 ? peak('positions') : fill('positions');
            ctx.globalAlpha = Math.min(1, widths[pair]) * (0.4 + 0.6 * flashes[pair]);
            ctx.lineWidth = widths[pair];
            ctx.stroke();
        });
        ctx.globalAlpha = 1;

        nights.today((row) => (here = row));
        names.forEach((name, row) => {
            const value = nights.totals[row];
            const target =
                value > 0 ? Math.max(2.5, largest * Math.sqrt(value / nights.peak)) : 1.5;
            radii[row] = ease(radii[row], target, dt, MOVE_MS);
            const at = row === here && value > 0;
            const y = yOf(row);
            ctx.beginPath();
            ctx.arc(x, y, radii[row], 0, 2 * Math.PI);
            ctx.fillStyle = value === 0 ? grid : at ? peak('positions') : fill('positions');
            ctx.fill();
            ctx.lineWidth = 2;
            ctx.strokeStyle = surface;
            ctx.stroke();

            ctx.textAlign = 'right';
            let right = x - 20;
            if (value > 0) {
                ctx.font = font(LABEL_PX);
                ctx.fillStyle = muted;
                const text = value.toLocaleString();
                ctx.fillText(text, right, y + 0.5);
                right -= ctx.measureText(text).width + 6;
            }
            ctx.font = font(LABEL_PX, at ? 700 : 500);
            ctx.fillStyle = value > 0 ? ink : muted;
            ctx.globalAlpha = value > 0 ? 1 : 0.55;
            let label = name;
            while (label.length > 2 && ctx.measureText(label).width > right) {
                label = `${label.replace(/…$/, '').slice(0, -1)}…`;
            }
            ctx.fillText(label, right, y + 0.5);
            ctx.globalAlpha = 1;
        });
    }

    function tip(x: number, y: number): string | null {
        const row = Math.floor((y / size.height) * names.length);
        if (x > size.width * 0.52 + 15 || row < 0 || row >= names.length) return null;
        const value = nights.totals[row];
        return `${names[row]}\n${value.toLocaleString()} ${plural(value, 'night')}`;
    }
</script>

<BoardCanvas {frame} {paint} {tip} label="Nights in each town, and the moves between them" />
