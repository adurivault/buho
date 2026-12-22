/** Between the pointer and the tooltip beside it. */
const GAP = 12;

/**
 * Where a tooltip goes for a pointer over `host`, in the host's pixels: below
 * and to the right of it, on the other side near an edge. `width` and `height`
 * are roughly what the tooltip takes; without a height it may run below.
 */
export function placeTooltip(
    event: PointerEvent,
    host: Element | undefined,
    { width = 200, height = 0 } = {}
): { x: number; y: number } {
    if (!host) return { x: 0, y: 0 };
    const box = host.getBoundingClientRect();
    const beside = (pointer: number, size: number, room: number) =>
        Math.max(0, size && pointer + GAP + size > room ? pointer - GAP - size : pointer + GAP);
    return {
        x: beside(event.clientX - box.left, width, box.width),
        y: beside(event.clientY - box.top, height, box.height),
    };
}
