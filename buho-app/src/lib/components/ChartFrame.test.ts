import { render } from '@testing-library/svelte';
import { describe, it, expect } from 'vitest';
import ChartFrame from './ChartFrame.svelte';

const named = (name: string) => {
    const node = document.createElement('div');
    node.dataset.testid = name;
    return node;
};

describe('ChartFrame', () => {
    it('draws the chart, no narrower than it can be read', () => {
        const { getByTestId } = render(ChartFrame, {
            chart: (width) => named(`at-${width}`),
            minWidth: 560,
        });
        expect(getByTestId('at-560')).toBeInTheDocument();
    });

    it('puts the next chart in the place of the last', async () => {
        const { rerender, getByTestId, queryByTestId } = render(ChartFrame, {
            chart: () => named('first'),
        });
        await rerender({ chart: () => named('second') });
        expect(queryByTestId('first')).not.toBeInTheDocument();
        expect(getByTestId('second')).toBeInTheDocument();
    });
});
