import type { SleepStage } from '#lib/types/sleep.ts';
import type { SleepRecord } from '#lib/data/sources/appleHealth/sleep.ts';
import { buildAgenda } from './agenda';
import { atMinute } from './life';
import { Random } from './random';
import type { WatchOptions } from './watch';

const MINUTE_MS = 60_000;

/**
 * The demo person's nights, as the watch's app copies them into Apple Health:
 * the only place a Garmin's stages can be read minute by minute, since its own
 * export keeps their totals only.
 *
 * A night goes round in cycles of an hour and a half. The deep sleep is mostly in
 * the first ones and the dreams in the last, and a night that starts in a bar has
 * less of both.
 */
export function generateNights(options: WatchOptions = {}): SleepRecord[] {
    const { agenda = buildAgenda(options) } = options;
    const random = new Random((options.seed ?? 20261122) + 7);
    const { days, origin } = agenda;
    const records: SleepRecord[] = [];

    for (const episode of agenda.episodes) {
        if (episode.type !== 'stay' || episode.activity !== 'sleep') continue;
        const day = days[Math.floor(episode.from / 1440)];
        // Without the watch there is no night, nor on the evening it is left to charge.
        if (!day || day.watchless || random.bool(0.04)) continue;

        // The agenda says when the light goes out; sleep comes a little later.
        // In instants from there on: a night the clocks change in is an hour shorter.
        let at = atMinute(origin, episode.from).getTime() + random.int(4, 22) * MINUTE_MS;
        const until = atMinute(origin, episode.to).getTime() - random.int(0, 8) * MINUTE_MS;
        const push = (stage: SleepStage, minutes: number) => {
            const end = Math.min(until, at + Math.max(1, Math.round(minutes)) * MINUTE_MS);
            if (end <= at) return;
            records.push({ writer: 'Connect', stage, startMs: at, endMs: end });
            at = end;
        };

        const rough = day.late || day.kind === 'sick';
        for (let cycle = 0; at < until; cycle += 1) {
            push('light', random.normal(cycle === 0 ? 18 : 28, 6));
            const deep = random.normal([44, 30, 14, 4][cycle] ?? 0, 8) * (rough ? 0.55 : 1);
            if (deep > 4) push('deep', deep);
            push('light', random.normal(16, 5));
            const rem = random.normal(8 + 9 * cycle, 5) * (rough ? 0.7 : 1);
            if (rem > 3) push('rem', rem);
            if (random.bool(rough ? 0.6 : 0.25)) push('awake', random.int(2, rough ? 18 : 8));
        }
    }
    return records;
}
