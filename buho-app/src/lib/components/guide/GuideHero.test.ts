import { render, screen } from '@testing-library/svelte';
import '@testing-library/jest-dom/vitest';
import { createRawSnippet } from 'svelte';
import { describe, expect, test } from 'vitest';
import GuideHero from './GuideHero.svelte';

const lede = createRawSnippet(() => ({ render: () => '<p>What it holds.</p>' }));

describe('GuideHero', () => {
    test('links to the page that says how to get the export', () => {
        render(GuideHero, {
            props: { kicker: 'Positions guide', title: 'Inside', source: 'strava', lede },
        });
        expect(screen.getByRole('link', { name: /How to get this export/ })).toHaveAttribute(
            'href',
            '/sources/strava'
        );
    });

    /** Nobody requests a Photos library: it is already on the disk. */
    test('a library on disk is found rather than requested', () => {
        render(GuideHero, {
            props: { kicker: 'Photos guide', title: 'Inside', source: 'apple-photos', lede },
        });
        expect(
            screen.getByRole('link', { name: /Where to find your Photos Library/ })
        ).toHaveAttribute('href', '/sources/apple-photos');
    });
});
