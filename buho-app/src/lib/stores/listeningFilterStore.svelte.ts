import { trackThrottled } from '#lib/analytics.ts';
import type { ListeningDateBounds } from '#lib/data/queries/common.ts';

class ListeningFilterStore {
    minDate = $state<string | null>(null);
    maxDate = $state<string | null>(null);
    startDate = $state<string | null>(null);
    endDate = $state<string | null>(null);

    /** The first and last day played: the range opens on all of it. */
    setBounds({ minDate, maxDate }: ListeningDateBounds) {
        this.minDate = minDate;
        this.maxDate = maxDate;
        this.startDate = minDate && maxDate ? minDate : null;
        this.endDate = minDate && maxDate ? maxDate : null;
    }

    setRange(startDate: string, endDate: string) {
        if (!this.minDate || !this.maxDate) return;
        // Dates are the user's data — send only that a date filter was used.
        trackThrottled('filter-set', 'date:date-range', {
            dimension: 'date',
            origin: 'date-range',
        });
        const clampedStart = startDate < this.minDate ? this.minDate : startDate;
        const clampedEnd = endDate > this.maxDate ? this.maxDate : endDate;
        this.startDate = clampedStart <= clampedEnd ? clampedStart : clampedEnd;
        this.endDate = clampedEnd >= clampedStart ? clampedEnd : clampedStart;
    }

    reset() {
        this.minDate = null;
        this.maxDate = null;
        this.startDate = null;
        this.endDate = null;
    }

    get hasBounds(): boolean {
        return Boolean(this.minDate && this.maxDate);
    }

    get rangeKey(): string {
        return `${this.startDate ?? ''}|${this.endDate ?? ''}`;
    }
}

export const listeningFilterStore = new ListeningFilterStore();
