import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render } from '@testing-library/svelte';
import ConstellationChart from './ConstellationChart.svelte';

describe('ConstellationChart', () => {
    beforeEach(() => {
        vi.useFakeTimers();
        vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
            // Mock RAF minimally to prevent infinite loops in tests but allow one render
            return setTimeout(() => cb(Date.now()), 0) as unknown as number;
        });
        vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => {
            clearTimeout(id as number);
        });
    });

    afterEach(() => {
        vi.restoreAllMocks();
        vi.useRealTimers();
    });

    const mockData = [
        {
            x: 1672531200000,
            y: 12.5,
            matched: true,
            metadata: { track: 'A', artist: 'B', playedAt: '2023-01-01', trackUri: null },
        },
    ];

    it('mounts without crashing and draws to canvas proxy', () => {
        const { container } = render(ConstellationChart, {
            data: mockData,
            width: 800,
            height: 600,
            timeDomain: [1672530000000, 1672540000000] as [number, number],
        });

        // y-area, main-area chrome, the WebGL points layer over it, x-area.
        const canvases = container.querySelectorAll('canvas');
        expect(canvases.length).toBe(4);

        /**
         * The points layer sits over the 2D canvas, so it carries `gl-layer` —
         * the class whose rule sets `pointer-events: none`. Without it the layer
         * would swallow every event, and the zoom behaviour and the tooltip's
         * hit-testing are both bound to the canvas underneath.
         */
        const glLayer = container.querySelector('.main-area canvas.gl-layer');
        expect(glLayer).toBeTruthy();

        const mainCanvas = container.querySelector('.main-area canvas:not(.gl-layer)');
        expect(mainCanvas).toBeTruthy();
        expect(mainCanvas?.getAttribute('width')).toBe('700'); // 800 - 92(sideWidth) - 8(gap)
        expect(mainCanvas?.getAttribute('height')).toBe('490'); // 600 - 102(bottomHeight) - 8(gap)

        const resetBtn = container.querySelector('.reset-btn');
        expect(resetBtn).toBeTruthy();
        expect(resetBtn?.textContent).toBe('Reset view');
    });

    /**
     * The brush extents stop short of their `<svg>` overlays (the axis labels,
     * the side insets), so a press can land on the `<svg>` itself. With the
     * brush called on the `<svg>`, d3-brush read `__data__.type` off it and
     * threw a TypeError on every such press. It lives on a `<g>` now, which has
     * no area of its own outside the brush's rects.
     */
    it('lets a press in the margin around an axis brush through without an error', () => {
        const errors: unknown[] = [];
        const onError = (event: ErrorEvent) => {
            errors.push(event.error);
            event.preventDefault();
        };
        window.addEventListener('error', onError);
        try {
            const { container } = render(ConstellationChart, {
                data: mockData,
                width: 800,
                height: 600,
                timeDomain: [1672530000000, 1672540000000] as [number, number],
            });
            vi.runOnlyPendingTimers();

            for (const area of ['.x-area', '.y-area']) {
                const svg = container.querySelector(`${area} svg`);
                expect(svg?.querySelector(':scope > g > .overlay')).toBeTruthy();
                svg!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
            }
            expect(errors).toEqual([]);
        } finally {
            window.removeEventListener('error', onError);
        }
    });
});
