/** Figures as the app prints them, in the reader's locale. */

/** A share as a whole percentage, or with one decimal under 10%: "37%", "4.2%". */
export function percent(share: number): string {
    const value = share * 100;
    if (value > 0 && value < 0.05) return `<${(0.1).toLocaleString()}%`;
    if (value > 0 && value < 10) return `${(Math.round(value * 10) / 10).toLocaleString()}%`;
    return `${Math.round(value).toLocaleString()}%`;
}

/** Kilometres, rounded the way a distance is read. */
export function formatKm(km: number): string {
    if (km < 10) return `${(Math.round(km * 10) / 10).toLocaleString()} km`;
    return `${Math.round(km).toLocaleString()} km`;
}

/** The word that goes with a count; the plural while the count is unknown. */
export const plural = (count: number | null | undefined, one: string, many = `${one}s`): string =>
    count === 1 ? one : many;
