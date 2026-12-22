/**
 * The name whose rows add up to the most, with its total; the first one on a
 * tie, null without rows. A row without a name counts for nobody.
 */
export function topTotal<T>(
    rows: T[],
    nameOf: (row: T) => string | null,
    valueOf: (row: T) => number
): { name: string; value: number } | null {
    const totals = new Map<string, number>();
    for (const row of rows) {
        const name = nameOf(row);
        if (name) totals.set(name, (totals.get(name) ?? 0) + valueOf(row));
    }
    let best: { name: string; value: number } | null = null;
    for (const [name, value] of totals) if (!best || value > best.value) best = { name, value };
    return best;
}
