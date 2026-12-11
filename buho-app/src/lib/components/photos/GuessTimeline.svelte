<script lang="ts">
    import type { GuessPoint } from '#lib/data/queries/photosQueries.ts';
    import { categoricalColor } from '#lib/utils/dimensionColors.ts';
    import FaceAvatar from './FaceAvatar.svelte';
    import { codeText } from '#lib/photos/faces.ts';
    import type { FaceAttributeId } from '#lib/types/photos.ts';
    import PhotoThumb from './PhotoThumb.svelte';

    /**
     * One person's guessed code, photo by photo, through time: each dot is a
     * face, on the row of the code Photos gave it. Hovering a dot shows the
     * photo and the face Photos guessed from, so each guess can be judged.
     */
    interface Props {
        points: GuessPoint[];
        /** Every code in play, in order, so colours match the bars above. */
        codes: string[];
        /** Which guess the codes are, to say them in words where known. */
        attribute: FaceAttributeId;
        /** Null for someone nobody named. */
        name: string | null;
    }

    let { points, codes, attribute, name }: Props = $props();

    let width = $state(0);
    const ROW = 26;
    /** Room for the longest row name: "Young adult or adult", or "Code 3". */
    const LEFT = $derived(
        Math.min(
            170,
            16 + 6.4 * Math.max(6, ...codes.map((code) => codeText(attribute, code).length))
        )
    );
    const AXIS = 20;
    /** How close the pointer has to come to a dot, in pixels. */
    const REACH = 14;

    const time = (date: string) => new Date(`${date}T00:00:00Z`).getTime();
    const extent = $derived.by(() => {
        if (!points.length) return [0, 1] as const;
        return [time(points[0].date), time(points[points.length - 1].date)] as const;
    });
    const rows = $derived(
        [...new Set([...codes, ...points.map((p) => String(p.code))])].sort(
            (a, b) => Number(a) - Number(b)
        )
    );
    const plot = $derived(Math.max(0, width - LEFT - 12));
    const x = (date: string) => {
        const [lo, hi] = extent;
        return LEFT + (hi > lo ? ((time(date) - lo) / (hi - lo)) * plot : plot / 2);
    };
    const y = (code: number) => rows.indexOf(String(code)) * ROW + ROW / 2;
    const yearTicks = $derived.by(() => {
        const [lo, hi] = extent;
        const first = new Date(lo).getUTCFullYear();
        const last = new Date(hi).getUTCFullYear();
        const every = Math.max(1, Math.ceil((last - first + 1) / Math.max(1, plot / 56)));
        const out: number[] = [];
        for (let year = first + 1; year <= last; year += every) out.push(year);
        return out;
    });
    const height = $derived(rows.length * ROW + AXIS);

    let hovered = $state<number | null>(null);
    const point = $derived(hovered == null ? null : (points[hovered] ?? null));

    function nearest(event: PointerEvent) {
        const svg = event.currentTarget as SVGSVGElement;
        const box = svg.getBoundingClientRect();
        const px = event.clientX - box.left;
        const py = event.clientY - box.top;
        let best: number | null = null;
        let bestDistance = REACH * REACH;
        points.forEach((p, i) => {
            const dx = x(p.date) - px;
            const dy = y(p.code) - py;
            const distance = dx * dx + dy * dy;
            if (distance <= bestDistance) {
                bestDistance = distance;
                best = i;
            }
        });
        hovered = best;
    }

    const day = (date: string) =>
        new Date(`${date}T00:00:00`).toLocaleDateString(undefined, {
            day: 'numeric',
            month: 'short',
            year: 'numeric',
        });

    /** The card sits beside the dot, flipped to its left past the middle. */
    const cardLeft = $derived(point ? x(point.date) : 0);
    const flip = $derived(cardLeft > width / 2);
</script>

<div class="timeline" bind:clientWidth={width}>
    {#if width > 0}
        <svg
            {width}
            {height}
            role="img"
            aria-label="Photos’ guess for each face, over time"
            onpointermove={nearest}
            onpointerleave={() => (hovered = null)}
        >
            {#each rows as code, i (code)}
                <line
                    x1={LEFT}
                    x2={LEFT + plot}
                    y1={i * ROW + ROW / 2}
                    y2={i * ROW + ROW / 2}
                    class="grid"
                />
                <text class="tick" x={LEFT - 8} y={i * ROW + ROW / 2} dy="0.35em" text-anchor="end">
                    {codeText(attribute, code)}
                </text>
            {/each}
            {#each points as p, i (i)}
                <circle
                    cx={x(p.date)}
                    cy={y(p.code)}
                    r={hovered === i ? 6 : 3.5}
                    fill={categoricalColor(Math.max(0, codes.indexOf(String(p.code))))}
                    fill-opacity={hovered === i ? 1 : 0.7}
                    class:active={hovered === i}
                />
            {/each}
            {#each yearTicks as year (year)}
                <text
                    class="tick"
                    x={x(`${year}-01-01`)}
                    y={rows.length * ROW + 14}
                    text-anchor="middle"
                >
                    {year}
                </text>
            {/each}
        </svg>

        {#if point}
            <div
                class="card"
                class:flip
                style:left="{cardLeft}px"
                style:top="{y(point.code)}px"
                role="tooltip"
            >
                <div class="photo">
                    <PhotoThumb uuid={point.asset} fit="contain" />
                </div>
                <div class="caption">
                    {#if point.face}
                        <FaceAvatar {name} face={point.face} size={44} />
                    {/if}
                    <span>
                        <strong>{codeText(attribute, point.code)}</strong><br />
                        {day(point.date)}
                    </span>
                </div>
            </div>
        {/if}
    {/if}
</div>

<style>
    .timeline {
        position: relative;
        width: 100%;
    }

    svg {
        cursor: crosshair;
    }

    .grid {
        stroke: hsl(var(--border));
    }

    .tick {
        font-size: 11px;
        fill: hsl(var(--muted-foreground));
    }

    circle.active {
        stroke: hsl(var(--card));
        stroke-width: 2;
    }

    .card {
        position: absolute;
        z-index: 5;
        width: 200px;
        transform: translate(14px, -50%);
        padding: 6px;
        border: 1px solid hsl(var(--border));
        border-radius: var(--radius-md, 8px);
        background: hsl(var(--card));
        box-shadow: 0 6px 20px hsl(0 0% 0% / 0.18);
        pointer-events: none;
    }

    .card.flip {
        transform: translate(calc(-100% - 14px), -50%);
    }

    .photo {
        aspect-ratio: 4 / 3;
        border-radius: 4px;
        overflow: hidden;
    }

    .caption {
        display: flex;
        align-items: center;
        gap: 0.5rem;
        margin-top: 6px;
        font-size: 0.75rem;
        line-height: 1.3;
    }
</style>
