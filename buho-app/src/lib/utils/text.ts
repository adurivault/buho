/** A text on one line, cut with an ellipsis past `max` characters. */
export function truncate(text: string, max: number): string {
    const line = text.replace(/\s+/g, ' ').trim();
    return line.length > max ? `${line.slice(0, max - 1)}…` : line;
}
