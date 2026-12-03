import { describe, expect, it } from 'vitest';
import { presenceLanes } from '#lib/visualizations/listeningGuide.ts';
import { playLengthChart, presenceLanesChart } from './listeningGuideCharts';

describe('playLengthChart', () => {
    const bins = [
        { bin: 0, plays: 40, minutes: 1 },
        { bin: 3, plays: 10, minutes: 2 },
        { bin: 40, plays: 90, minutes: 300 },
        { bin: 120, plays: 4, minutes: 80 },
    ];

    it('draws a bar per length that has plays, the short ones in the strong colour', () => {
        const node = playLengthChart(bins);
        const bars = [...node.querySelectorAll('svg path[fill]')].filter((bar) =>
            bar.getAttribute('fill')?.includes('listening')
        );
        expect(bars).toHaveLength(4);
        expect(bars.filter((bar) => bar.getAttribute('fill')?.includes('--peak-'))).toHaveLength(2);
    });

    it('marks the 30-second line', () => {
        const node = playLengthChart(bins);
        expect(node.querySelector('line[stroke-dasharray]')).not.toBeNull();
        expect(node.textContent).toContain('30 seconds');
    });

    it('says so when no play records a length', () => {
        expect(playLengthChart([]).classList.contains('chart-empty')).toBe(true);
    });
});

describe('presenceLanesChart', () => {
    const lanes = presenceLanes(
        [
            { kind: 'device', lane: 'Android', month: '2020-01', plays: 10 },
            { kind: 'device', lane: 'Android', month: '2020-02', plays: 10 },
            { kind: 'device', lane: 'Windows', month: '2020-02', plays: 30 },
        ],
        'device'
    ).map((lane) => ({ ...lane, label: lane.lane }));

    it('names each lane and draws a mark per month with plays', () => {
        const node = presenceLanesChart([{ title: 'Device', lanes }], ['2020-01', '2020-02']);
        expect(node.textContent).toContain('Device');
        expect(node.textContent).toContain('Android');
        expect(node.textContent).toContain('Windows');
        expect(node.querySelectorAll('svg rect[fill-opacity]')).toHaveLength(3);
    });

    it('says so when nothing names a device or a country', () => {
        const node = presenceLanesChart([{ title: 'Device', lanes: [] }], ['2020-01']);
        expect(node.classList.contains('chart-empty')).toBe(true);
    });
});
