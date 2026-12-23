import { render, screen, within } from '@testing-library/svelte';
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, test } from 'vitest';
import ViewerPage from './+page.svelte';
import { entries, load } from './+page.ts';
import { DATA_MODULES } from '#lib/data/modules.ts';
import { CATALOG_SOURCES, modulesFilledBy } from '#lib/data/sources/catalog.ts';
import { dataStore } from '#lib/stores/dataStore.svelte.ts';
import { VIEWERS, viewerOf, viewerSource, type Viewer } from '#lib/viewer/viewers.ts';

const garmin = viewerOf('garmin')!;

function renderViewer(viewer: Viewer) {
    return render(ViewerPage, { props: { params: { source: viewer.id }, data: { viewer } } });
}

afterEach(() => dataStore.reset());

describe('viewers', () => {
    test('every export of the catalog has one', () => {
        expect(VIEWERS.map(({ id }) => id).sort()).toEqual(
            CATALOG_SOURCES.map(({ id }) => id).sort()
        );
    });

    test('each one opens an export of the catalog, and shows every module it fills', () => {
        for (const viewer of VIEWERS) {
            const fills = modulesFilledBy(viewerSource(viewer)).map((module) => module.id);
            const shown = new Set(viewer.parts.map((part) => part.module));
            expect([...shown].sort(), viewer.id).toEqual([...fills].sort());
        }
    });

    test('its description fits in a search result', () => {
        for (const viewer of VIEWERS) {
            expect(viewer.description.length, viewer.id).toBeLessThanOrEqual(160);
            expect(viewer.seoTitle.length, viewer.id).toBeLessThanOrEqual(60);
        }
    });

    test('its sample is of a module it shows, and that has one', () => {
        for (const { demo, parts } of VIEWERS) {
            if (!demo) continue;
            expect(parts.map((part) => part.module)).toContain(demo.module);
            expect(DATA_MODULES.find(({ id }) => id === demo.module)?.hasDemo).toBe(true);
        }
    });
});

describe('viewer page', () => {
    test('one page is generated per viewer, and any other address is a 404', () => {
        expect(entries()).toEqual(VIEWERS.map((viewer) => ({ source: viewer.id })));
        // @ts-expect-error — only `params` is read, so the full LoadEvent is noise.
        expect(load({ params: { source: 'garmin' } }).viewer.title).toBe('Garmin data viewer');
        // @ts-expect-error — see above.
        expect(() => load({ params: { source: 'napster' } })).toThrow();
    });

    test('it opens on its name and somewhere to drop the file', () => {
        renderViewer(garmin);
        expect(
            screen.getByRole('heading', { level: 1, name: /Garmin data viewer/ })
        ).toBeInTheDocument();
        const zone = document.querySelector<HTMLElement>('.zone')!;
        expect(within(zone).getByText(garmin.drop.title)).toBeInTheDocument();
        expect(within(zone).getByRole('button', { name: 'Choose files' })).toBeInTheDocument();
    });

    test('with nothing loaded, each part leads to its guide and the sample is on offer', () => {
        renderViewer(garmin);
        const hrefs = [...document.querySelectorAll('.words a')].map((a) => a.getAttribute('href'));
        expect(hrefs).toEqual([
            '/health/guide/garmin',
            '/steps/guide/garmin',
            '/positions/guide/garmin',
        ]);
        expect(screen.getByRole('button', { name: garmin.demo!.label })).toBeInTheDocument();
    });

    test('once a module holds data, its part opens it and the sample is gone', () => {
        dataStore.loaded.steps = true;
        renderViewer(garmin);
        expect(screen.getByRole('link', { name: 'Open Steps →' })).toHaveAttribute(
            'href',
            '/steps/explore'
        );
        expect(screen.queryByRole('button', { name: garmin.demo!.label })).not.toBeInTheDocument();
        expect(screen.getByText(/Ready to open/)).toBeInTheDocument();
    });

    test('two parts on one module share a single way into it', () => {
        dataStore.loaded.listening = true;
        renderViewer(viewerOf('spotify')!);
        expect(document.querySelectorAll('.part')).toHaveLength(2);
        expect(document.querySelectorAll('.words a')).toHaveLength(1);
        expect(document.querySelectorAll('.open a')).toHaveLength(1);
    });

    test('someone with no export yet is sent to the page that says how to get it', () => {
        renderViewer(garmin);
        expect(screen.getByRole('link', { name: /No export yet/ })).toHaveAttribute(
            'href',
            '/sources/garmin'
        );
    });
});
