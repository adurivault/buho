import { SLEEP_STAGES, type SleepStage } from '#lib/types/sleep.ts';
import { categoricalColor, otherColor } from '#lib/utils/dimensionColors.ts';
import type { ColorStop } from './signalGrid';

/**
 * A stage's colour. Kinds rather than amounts, so the categorical hues rather
 * than the ramp of the readings; a time in bed is the neutral, for a night of
 * which nothing else is known.
 */
const COLOR: Record<SleepStage, () => string> = {
    deep: () => categoricalColor(6),
    light: () => categoricalColor(0),
    rem: () => categoricalColor(4),
    asleep: () => categoricalColor(2),
    awake: () => categoricalColor(3),
    in_bed: otherColor,
};

/** One stop per stage, at its place in `SLEEP_STAGES`. Reads the theme. */
export const sleepStops = (): ColorStop[] =>
    SLEEP_STAGES.map(({ id }, value) => ({ value, color: COLOR[id]() }));
