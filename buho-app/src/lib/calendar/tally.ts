/**
 * What each name held over the days just before the one shown, however many
 * names there are: the messages of each conversation, the minutes of each
 * artist, the kilometres of each hour of the day.
 *
 * Kept up to date a day at a time — the day that comes in added, the one that
 * leaves taken off — so playing a history costs what a day holds, not what the
 * history does.
 *
 * Pure (no DB, no DOM).
 */
import { DAY_MS } from '#lib/utils/dates.ts';

/** Who or what each day holds, once a day each: a conversation, an artist, a city. */
export interface DayNames {
    /** Days since 1970, ascending. */
    day: ArrayLike<number>;
    /** The name's number, counted from 0. */
    name: ArrayLike<number>;
}

/** The same, with how much of it the day held. */
export interface DayTallies extends DayNames {
    value: ArrayLike<number>;
    /** What each number stands for; empty where the number says it, as an hour does. */
    labels: string[];
}

/** The window that keeps everything counted so far. */
export const SINCE_START = 0;

export class RollingTally {
    /** Each name's total over the window. */
    readonly totals: Float64Array;
    /** How many of the window's days hold each name. */
    readonly days: Int32Array;
    /** The highest total each name reaches on any day of the history, and the highest of those. */
    readonly peaks: Float64Array;
    readonly peak: number;

    readonly #rows: DayTallies;
    readonly #window: number;
    /** The history's first day, counted from 1970. */
    readonly #first: number;
    #entering = 0;
    #leaving = 0;
    #at = -1;

    /**
     * @param firstMs the history's first midnight; days are counted from it.
     * @param window how many days are kept, the one shown included; or {@link SINCE_START}.
     * @param count how many days the history runs for.
     * @param size how many names there are, where `rows.labels` does not say.
     */
    constructor(
        rows: DayTallies,
        firstMs: number,
        window: number,
        count: number,
        size = rows.labels.length
    ) {
        this.#rows = rows;
        this.#window = window;
        this.#first = Math.round(firstMs / DAY_MS);
        this.totals = new Float64Array(size);
        this.days = new Int32Array(size);
        this.peaks = new Float64Array(size);
        this.seek(count - 1);
        this.peak = this.peaks.reduce((top, value) => Math.max(top, value), 0);
        this.seek(0);
    }

    /** Move the window's last day to `index`, counted from the history's first. */
    seek(index: number) {
        if (index < this.#at) {
            this.totals.fill(0);
            this.days.fill(0);
            this.#entering = 0;
            this.#leaving = 0;
            this.#at = -1;
        }
        const { day, name, value } = this.#rows;
        while (this.#at < index) {
            this.#at++;
            if (this.#window !== SINCE_START) {
                const gone = this.#first + this.#at - this.#window;
                while (this.#leaving < this.#entering && day[this.#leaving] <= gone) {
                    const n = name[this.#leaving];
                    // Back to a true zero, so what rounding leaves behind does not pile up.
                    this.totals[n] =
                        --this.days[n] === 0
                            ? 0
                            : Math.max(0, this.totals[n] - value[this.#leaving]);
                    this.#leaving++;
                }
            }
            const today = this.#first + this.#at;
            while (this.#entering < day.length && day[this.#entering] <= today) {
                const n = name[this.#entering];
                this.totals[n] += value[this.#entering];
                this.days[n]++;
                if (this.totals[n] > this.peaks[n]) this.peaks[n] = this.totals[n];
                this.#entering++;
            }
        }
    }

    /** What the day at `index` itself held, a call per name; the window has to end on it. */
    today(visit: (name: number, value: number) => void) {
        const { day, name, value } = this.#rows;
        for (let k = this.#entering - 1; k >= 0 && day[k] === this.#first + this.#at; k--) {
            visit(name[k], value[k]);
        }
    }
}

/** The `count` highest of `totals`, highest first; the ones at zero left out. */
export function highest(totals: ArrayLike<number>, count: number): number[] {
    const top: number[] = [];
    for (let n = 0; n < totals.length; n++) {
        const value = totals[n];
        if (value <= 0) continue;
        if (top.length === count && value <= totals[top[count - 1]]) continue;
        let k = top.length;
        while (k > 0 && totals[top[k - 1]] < value) k--;
        top.splice(k, 0, n);
        if (top.length > count) top.pop();
    }
    return top;
}
