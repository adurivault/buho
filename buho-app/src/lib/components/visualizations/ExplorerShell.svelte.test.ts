import { cleanup, render, screen } from '@testing-library/svelte';
import { createRawSnippet, flushSync } from 'svelte';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import ExplorerShell from './ExplorerShell.svelte';
import type { ExplorerPoint } from '#lib/data/queries/points.ts';
import { Explorer } from '#lib/explorer/explorer.svelte.ts';
import { dataStore } from '#lib/stores/dataStore.svelte.ts';
import { explorerFilters } from '#lib/stores/explorerFilters.svelte.ts';

const GESTURE = 'Click or drag on a chart to filter the others.';

let stop = () => {};

/** The shell round an Explorer whose points never land: the header is what is tested. */
function open() {
    let explorer!: Explorer<ExplorerPoint>;
    stop = $effect.root(() => {
        explorer = new Explorer<ExplorerPoint>({
            module: 'activity',
            load: () => new Promise(() => {}),
            breakdowns: [{ key: 'dayofweek', field: 'dow', label: 'Day' }],
            measures: [{ key: 'entries', label: 'Entries', of: () => 1, format: String }],
        });
    });
    flushSync();
    render(ExplorerShell<ExplorerPoint>, {
        props: {
            explorer,
            indicators: [],
            tooltip: () => ({ title: '', rows: [] }) as never,
            rightName: 'treemap',
            right: createRawSnippet(() => ({ render: () => '<p>Tiles</p>' })),
        },
    });
    return explorer;
}

beforeEach(() => {
    dataStore.reset();
    dataStore.loaded.activity = true;
});

afterEach(() => {
    cleanup();
    stop();
    dataStore.reset();
    explorerFilters.activity.reset();
});

describe('the Explorer on the sample', () => {
    it('says the charts filter one another, until one does', () => {
        dataStore.demoModules.activity = true;
        const explorer = open();
        expect(screen.getByText(GESTURE)).toBeInTheDocument();

        explorer.filter('dayofweek', '1', 'pie');
        flushSync();
        expect(screen.queryByText(GESTURE)).toBeNull();
        expect(screen.getByRole('button', { name: 'Clear all filters' })).toBeInTheDocument();
    });

    it('says nothing over the visitor’s own data', () => {
        open();
        expect(screen.queryByText(GESTURE)).toBeNull();
    });
});
