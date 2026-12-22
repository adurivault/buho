<script lang="ts">
    /**
     * The conversations round the reader: each a bubble as large as its
     * messages over the days counted, and the more of them the closer. One that
     * falls silent drifts out and goes. The ring round a bubble splits it into
     * what the reader sent and what they received.
     */
    import { RollingTally, highest, type DayTallies } from '#lib/calendar/tally.ts';
    import { receivedColor } from '#lib/utils/dimensionColors.ts';
    import { percent, plural } from '#lib/utils/format.ts';
    import { ease, separate, type Bubble, type Frame } from '#lib/visualizations/timelapseBoard.ts';
    import BoardCanvas, { LABEL_PX, type Pen } from './BoardCanvas.svelte';

    interface Props {
        conversations: DayTallies;
        sent: ArrayLike<number>;
        firstMs: number;
        count: number;
        window: number;
        frame: Frame;
    }

    let { conversations, sent, firstMs, count, window: counted, frame }: Props = $props();

    const MOVE_MS = 420;
    const FLASH_MS = 380;
    /** The most conversations drawn at once. */
    const MOST = 42;
    const YOU_RADIUS = 13;
    /** The angle between one conversation and the next: no two ever line up. */
    const GOLDEN = Math.PI * (3 - Math.sqrt(5));

    const tally = $derived(new RollingTally(conversations, firstMs, counted, count));
    const sentTally = $derived(
        new RollingTally({ ...conversations, value: sent }, firstMs, counted, count)
    );

    interface Moon extends Bubble {
        name: number;
        /** 0 gone, 1 there. */
        shown: number;
        /** Lit on the days it holds a message. */
        flash: number;
        share: number;
    }
    let moons: Moon[] = [];
    let cast: RollingTally | null = null;
    const you: Bubble = { x: 0, y: 0, r: YOU_RADIUS };

    function paint(pen: Pen, now: Frame) {
        const { ctx, width, height, font, ink, muted, grid, surface, fill, peak } = pen;
        if (cast !== tally) {
            // Other names, or other days: what was drawn is no longer known by its number.
            if (cast?.totals.length !== tally.totals.length) moons = [];
            cast = tally;
        }
        const day = Math.floor(now.index);
        tally.seek(day);
        sentTally.seek(day);

        const top = highest(tally.totals, MOST);
        const strongest = top.length ? tally.totals[top[0]] : 1;
        const reachX = width / 2;
        const reachY = height / 2;
        const largest = Math.min(width, height) * 0.19;

        const known = new Map(moons.map((moon) => [moon.name, moon]));
        for (const name of top) {
            if (known.has(name)) continue;
            const angle = name * GOLDEN;
            const moon = {
                name,
                x: Math.cos(angle) * reachX,
                y: Math.sin(angle) * reachY,
                r: 0,
                shown: 0,
                flash: 0,
                share: 0,
            };
            moons.push(moon);
            known.set(name, moon);
        }
        const active = new Set(top);
        const { dt } = now;
        for (const moon of moons) {
            const value = active.has(moon.name) ? tally.totals[moon.name] : 0;
            const angle = moon.name * GOLDEN;
            const far = value > 0 ? 0.3 + 0.62 * (1 - Math.sqrt(value / strongest)) : 1.15;
            const radius = value > 0 ? Math.max(2.5, largest * Math.sqrt(value / tally.peak)) : 0;
            moon.r = ease(moon.r, radius, dt, MOVE_MS);
            moon.x = ease(moon.x, Math.cos(angle) * reachX * far, dt, MOVE_MS);
            moon.y = ease(moon.y, Math.sin(angle) * reachY * far, dt, MOVE_MS);
            moon.shown = ease(moon.shown, value > 0 ? 1 : 0, dt, MOVE_MS);
            moon.flash = ease(moon.flash, 0, dt, FLASH_MS);
            if (value > 0) moon.share = sentTally.totals[moon.name] / value;
        }
        moons = moons.filter((moon) => active.has(moon.name) || moon.shown > 0.02);
        if (dt < Infinity && dt > 0) {
            tally.today((name) => {
                const moon = known.get(name);
                if (moon) moon.flash = 1;
            });
        }
        you.x = 0;
        you.y = 0;
        const all = [you, ...moons];
        for (let round = 0; round < (dt === Infinity ? 24 : 3); round++) {
            separate(all, 1);
            you.x = 0;
            you.y = 0;
        }
        for (const moon of moons) {
            if (!active.has(moon.name)) continue;
            moon.x = Math.max(moon.r - reachX + 1, Math.min(reachX - moon.r - 1, moon.x));
            moon.y = Math.max(moon.r - reachY + 1, Math.min(reachY - moon.r - 1, moon.y));
        }

        ctx.save();
        ctx.translate(reachX, reachY);
        for (const moon of moons) {
            ctx.globalAlpha = moon.shown * (0.6 + 0.4 * moon.flash);
            ctx.strokeStyle = moon.flash > 0.05 ? peak('messages') : grid;
            ctx.lineWidth = 1 + moon.flash;
            ctx.beginPath();
            ctx.moveTo(0, 0);
            ctx.lineTo(moon.x, moon.y);
            ctx.stroke();
        }
        const received = receivedColor();
        ctx.textAlign = 'center';
        for (const moon of moons) {
            const { x, y, r } = moon;
            ctx.globalAlpha = moon.shown;
            ctx.beginPath();
            ctx.arc(x, y, r, 0, 2 * Math.PI);
            ctx.fillStyle = surface;
            ctx.fill();
            ctx.globalAlpha = moon.shown * (0.3 + 0.3 * moon.flash);
            ctx.fillStyle = fill('messages');
            ctx.fill();
            ctx.globalAlpha = moon.shown;
            if (r > 4) {
                const cut = -Math.PI / 2 + moon.share * 2 * Math.PI;
                ctx.lineWidth = r > 12 ? 2.5 : 1.5;
                ctx.beginPath();
                ctx.arc(x, y, r - ctx.lineWidth / 2, -Math.PI / 2, cut);
                ctx.strokeStyle = peak('messages');
                ctx.stroke();
                ctx.beginPath();
                ctx.arc(x, y, r - ctx.lineWidth / 2, cut, 1.5 * Math.PI);
                ctx.strokeStyle = received;
                ctx.stroke();
            }
            if (r > 13) {
                ctx.fillStyle = ink;
                write(pen, conversations.labels[moon.name], x, y, 2 * r - 7);
            }
        }
        ctx.globalAlpha = 1;
        ctx.beginPath();
        ctx.arc(0, 0, YOU_RADIUS, 0, 2 * Math.PI);
        ctx.fillStyle = peak('messages');
        ctx.fill();
        ctx.font = font(10, 700);
        ctx.fillStyle = surface;
        ctx.fillText('You', 0, 0.5);
        ctx.restore();

        if (top.length === 0) {
            ctx.font = font(LABEL_PX);
            ctx.fillStyle = muted;
            ctx.textAlign = 'center';
            ctx.fillText('No message', width / 2, height - 10);
        }
        center = { x: reachX, y: reachY };
    }

    let center = { x: 0, y: 0 };

    /** The smallest a name is written. */
    const SMALLEST_PX = 8;

    /** A name on its bubble: whole where it fits, else its first word, smaller if it has to be. */
    function write({ ctx, font }: Pen, name: string, x: number, y: number, room: number) {
        ctx.font = font(LABEL_PX, 600);
        if (ctx.measureText(name).width > room) {
            name = name.split(/\s+/)[0];
            const size = Math.min(LABEL_PX, (LABEL_PX * room) / ctx.measureText(name).width);
            if (size < SMALLEST_PX) return;
            ctx.font = font(size, 600);
        }
        ctx.fillText(name, x, y);
    }

    function tip(x: number, y: number): string | null {
        const moon = moons.find(
            (one) => Math.hypot(x - center.x - one.x, y - center.y - one.y) <= Math.max(one.r, 7)
        );
        if (!moon) return null;
        const value = tally.totals[moon.name];
        if (value === 0) return null;
        return `${conversations.labels[moon.name]}\n${value.toLocaleString()} ${plural(value, 'message')}, ${percent(moon.share)} sent`;
    }
</script>

<BoardCanvas
    {frame}
    {paint}
    {tip}
    label="Conversations, each a bubble as large as its messages over the days counted"
/>
