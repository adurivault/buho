import * as db from '#lib/data/db/index.ts';
import { attributeZones } from '#lib/data/geo/attributeZones.ts';
import { buildDays } from '#lib/data/geo/buildDays.ts';
import { loadGeoAssets } from '#lib/data/geo/loadGeoAssets.ts';
import { durationBucket, failureReason, trackEvent } from '#lib/analytics.ts';

/** Where the enrichment is, for the progress line and the views waiting on it. */
export interface GeoState {
    status: 'running' | 'done' | 'failed';
    message: string;
    progress?: number;
}

/**
 * What is derived from the positions table once it is filled: the daily summary
 * (`position_days`) and the place names (zone attribution).
 *
 * Both are far slower than the import and nothing on the first screen needs
 * them, so they run in the background and report here, never into
 * `dataStore.loading`: the routes gate on that one, and the map and the
 * constellation are usable while this runs.
 */
class GeoEnrichment {
    state = $state<GeoState | null>(null);
    /** Bumped once the place names are in; views needing geo columns watch this. */
    version = $state(0);
    /**
     * Bumped every time `position_days` is built: once straight from the
     * segments, then again with the place names. The day-based views watch this,
     * so they don't wait on the whole attribution.
     */
    daysVersion = $state(0);
    /** Tells one run from the next, so a superseded one can stop. */
    private run = 0;

    get ready(): boolean {
        return this.state?.status === 'done';
    }

    get failed(): boolean {
        return this.state?.status === 'failed';
    }

    /** The positions are about to change: stop any run over the old rows, and drop the days. */
    async clear(): Promise<void> {
        this.run += 1;
        this.state = null;
        await db.dropTable('position_days');
    }

    reset(): void {
        this.run += 1;
        this.state = null;
        this.version = 0;
        this.daysVersion = 0;
    }

    /**
     * Build the days, locate every point, then build the days again so they
     * carry their place names. A later `clear` or `start` supersedes this run,
     * which then stops between two batches rather than writing into tables that
     * have been rebuilt since.
     */
    async start(): Promise<void> {
        const run = ++this.run;
        const startedAt = Date.now();
        const isStale = () => run !== this.run;
        const signal = {
            get aborted() {
                return isStale();
            },
        };
        this.state = { status: 'running', message: 'Building daily summary...', progress: 0.02 };

        try {
            await buildDays();
            if (signal.aborted) return;
            this.daysVersion += 1;

            await db.loadSpatial();
            await loadGeoAssets();
            if (signal.aborted) return;

            this.state = { status: 'running', message: 'Locating points...', progress: 0.05 };
            const completed = await attributeZones((processed, total) => {
                const fraction = total > 0 ? processed / total : 1;
                this.state = {
                    status: 'running',
                    message:
                        total > 0
                            ? `Locating points... ${processed.toLocaleString()} / ${total.toLocaleString()}`
                            : 'Locating points...',
                    progress: 0.05 + fraction * 0.9,
                };
            }, signal);
            if (!completed || signal.aborted) return;

            this.state = { status: 'running', message: 'Naming your places...', progress: 0.96 };
            await buildDays();
            if (signal.aborted) return;
            this.daysVersion += 1;

            this.state = { status: 'done', message: 'Location details ready', progress: 1 };
            this.version += 1;
            trackEvent('geo-enrich', {
                status: 'done',
                ms: durationBucket(Date.now() - startedAt),
            });
        } catch (error) {
            // Best-effort: the positions stay usable without their place names.
            console.error('Geo attribution failed:', error);
            if (signal.aborted) return;
            this.state = { status: 'failed', message: 'Location details unavailable' };
            trackEvent('geo-enrich', {
                status: 'failed',
                reason: failureReason(error),
                ms: durationBucket(Date.now() - startedAt),
            });
        }
    }
}

export const geoEnrichment = new GeoEnrichment();
