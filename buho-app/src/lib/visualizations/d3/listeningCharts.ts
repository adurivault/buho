import type { HourWeekdayCell } from '#lib/data/queries/temporalQueries.ts';
import type { Measure } from '#lib/data/sql/measure.ts';
import { formatMeasure, measureAxisLabel } from '#lib/utils/measure.ts';
import { weekHourChart } from './weekHour';

/**
 * Listening by weekday and hour. Both numbers are on every cell — the query
 * counts them in one pass — so the measure only picks which one the colour is
 * scaled by.
 */
export function listeningClockChart(
    data: HourWeekdayCell[],
    options: { width?: number; measure?: Measure } = {}
): HTMLElement {
    const { width = 900, measure = 'minutes' } = options;
    return weekHourChart(
        data.map((cell) => ({
            dow: cell.dow,
            hour: cell.hour,
            value: measure === 'plays' ? cell.plays : cell.minutes,
        })),
        {
            module: 'listening',
            label: 'Listening by weekday and hour',
            legend: measureAxisLabel(measure),
            format: (value) => formatMeasure(measure, value),
            empty: 'No listening in this range.',
            width,
        }
    );
}
