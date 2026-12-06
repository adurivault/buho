import { render, screen } from '@testing-library/svelte';
import '@testing-library/jest-dom/vitest';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import AcrossEmpty from './AcrossEmpty.svelte';

const device = vi.hoisted(() => ({ showcase: false }));

vi.mock('$app/state', () => ({
    page: { url: new URL('http://localhost/spotify-mapped') },
}));

vi.mock('#lib/stores/deviceStore.svelte.ts', () => ({
    deviceStore: {
        get showcase() {
            return device.showcase;
        },
    },
}));

beforeEach(() => {
    device.showcase = false;
});

describe('AcrossEmpty', () => {
    test('on a phone, offers the link to open the page on a computer', () => {
        device.showcase = true;
        render(AcrossEmpty, { props: { page: 'mapped', onDemo: () => {}, building: false } });

        expect(
            screen.getByRole('heading', { name: 'Best on a bigger screen' })
        ).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Send me the link' })).toBeInTheDocument();
        // Advice, not a wall: the drop zone and the sample stay.
        expect(screen.getByRole('button', { name: 'Load demo data' })).toBeInTheDocument();
    });

    test('on a computer, says nothing of it', () => {
        render(AcrossEmpty, { props: { page: 'calendar', onDemo: () => {}, building: false } });

        expect(screen.queryByRole('button', { name: 'Send me the link' })).not.toBeInTheDocument();
    });
});
