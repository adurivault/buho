import { fireEvent, render, screen, within } from '@testing-library/svelte';
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import AppSidebar from './AppSidebar.svelte';
import { dataStore } from '#lib/stores/dataStore.svelte.ts';
import { resetRail } from '#lib/stores/railStore.svelte.ts';

// A page the tests move between routes.
const page = vi.hoisted(() => ({
    url: new URL('http://localhost/listening/guide'),
    params: {},
    route: { id: '/listening/guide' as string },
    status: 200,
    error: null,
    data: {},
    form: null,
}));
vi.mock('$app/state', () => ({ page }));

// A phone or not: on one, the Explorers are not offered.
const device = vi.hoisted(() => ({ showcase: false, handheld: false }));
vi.mock('#lib/stores/deviceStore.svelte.ts', () => ({
    deviceStore: device,
    exploreAnyway: () => {},
}));

function goTo(path: string) {
    page.url = new URL(`http://localhost${path}`);
    page.route = { id: path };
}

const link = (name: string) => screen.getByRole('link', { name });
const home = () => link('Buho');
const sidebar = () => document.querySelector('aside.sidebar') as HTMLElement;
const railToggle = () => screen.getByRole('button', { name: /sidebar/ });

/** The tooltip line a link is described by. */
function tooltip(element: HTMLElement): string {
    const id = element.getAttribute('aria-describedby');
    return (id && document.getElementById(id)?.textContent) || '';
}

describe('AppSidebar', () => {
    beforeEach(() => goTo('/listening/guide'));

    afterEach(() => {
        dataStore.reset();
        resetRail();
        device.showcase = false;
    });

    test('renders the home logo, the pages across modules and every module', () => {
        render(AppSidebar);

        expect(home()).toHaveAttribute('href', '/');
        // The pages across modules each by name, not behind one glyph.
        expect(link('Calendar')).toHaveAttribute('href', '/calendar');
        expect(link('Timelapse')).toHaveAttribute('href', '/timelapse');
        expect(link('Replay')).toHaveAttribute('href', '/replay');
        expect(link('Spotify Mapped')).toHaveAttribute('href', '/spotify-mapped');
        // A module holding nothing opens on its guide.
        expect(link('Listening')).toHaveAttribute('href', '/listening/guide');
        expect(link('Positions')).toHaveAttribute('href', '/positions/guide');
        expect(link('Messages')).toHaveAttribute('href', '/messages/guide');
    });

    test('a module holding data opens on its Explorer, the others still on their guide', () => {
        dataStore.loaded.messages = true;
        render(AppSidebar);

        expect(link('Messages')).toHaveAttribute('href', '/messages/explore');
        expect(link('Listening')).toHaveAttribute('href', '/listening/guide');
    });

    test('on a phone, where the Explorer is not offered, a module opens on its guide', () => {
        device.showcase = true;
        dataStore.loaded.messages = true;
        render(AppSidebar);

        expect(link('Messages')).toHaveAttribute('href', '/messages/guide');
    });

    test('has a theme toggle and a button that folds or opens the rail', () => {
        render(AppSidebar);

        expect(screen.getByRole('button', { name: /Dark mode|Light mode/ })).toBeInTheDocument();
        expect(railToggle()).toBeInTheDocument();
        expect(screen.getAllByRole('button')).toHaveLength(2);
    });

    test('highlights the group of the current route', () => {
        render(AppSidebar);

        expect(link('Listening')).toHaveClass('active');
        expect(home()).not.toHaveClass('active');
        expect(link('Calendar')).not.toHaveClass('active');
    });

    describe('open or folded', () => {
        test('open on a page that is read, folded on a wide one', () => {
            const guide = render(AppSidebar);
            expect(sidebar()).toHaveClass('open');
            expect(railToggle()).toHaveAttribute('aria-expanded', 'true');
            guide.unmount();

            goTo('/listening/explore');
            render(AppSidebar);
            expect(sidebar()).not.toHaveClass('open');
            expect(railToggle()).toHaveAccessibleName('Keep the sidebar open');
        });

        test('folded on one guide stays folded on the next, and leaves the Explorers be', async () => {
            const first = render(AppSidebar);
            await fireEvent.click(railToggle());
            expect(sidebar()).not.toHaveClass('open');
            first.unmount();

            goTo('/messages/guide');
            const next = render(AppSidebar);
            expect(sidebar()).not.toHaveClass('open');
            await fireEvent.click(railToggle());
            expect(sidebar()).toHaveClass('open');
            next.unmount();

            goTo('/steps/explore');
            render(AppSidebar);
            expect(sidebar()).not.toHaveClass('open');
        });

        test('folded, every entry keeps its name for a screen reader', () => {
            goTo('/listening/explore');
            render(AppSidebar);

            expect(link('Calendar')).toBeInTheDocument();
            expect(link('Listening')).toBeInTheDocument();
            expect(link('Sources')).toBeInTheDocument();
        });
    });

    test('lists the groups in order, each saying what feeds it', () => {
        const { container } = render(AppSidebar);

        // Named after the dataset and pointing at whatever fills it. Positions
        // names four exports because a Garmin archive carries GPS tracks as
        // well as step counters — the reason no module is called "Garmin".
        const groups = [...container.querySelectorAll<HTMLElement>('nav a.nav-link')];
        expect(groups.map(tooltip)).toEqual([
            'All modules on one calendar',
            'Your whole history played day after day on one dashboard',
            'Your routes by time of day, with messages, music and searches',
            'Your plays, messages and searches on the map',
            'From Last.fm, Spotify, Apple Music or Deezer',
            'From Netflix, Prime Video or Apple TV',
            'From Google Timeline, Arc Timeline, Dawarich, Strava or Garmin Connect',
            'From WhatsApp, iMessage, Telegram, Messenger or Instagram',
            'From Google Takeout',
            'From Apple Health, Fitbit or Garmin Connect',
            'From Apple Health, Fitbit, Garmin Connect or Oura',
            'From Apple Photos',
        ]);
    });

    test('the Steps entry carries the footprints, not the maker mark', () => {
        // Sidebar glyphs stand for the data, not whoever recorded it. Garmin's
        // own triangle marks the export, which only /sources talks about.
        const { container } = render(AppSidebar);

        expect(link('Steps').querySelector('.lucide-footprints')).toBeTruthy();
        expect(container.querySelector('.lucide-triangle')).toBeNull();
    });

    test('links to the sources reference page and the FAQ', () => {
        render(AppSidebar);

        expect(screen.getByText('Sources').closest('a')).toHaveAttribute('href', '/sources');
        expect(screen.getByText('FAQ').closest('a')).toHaveAttribute('href', '/faq');
    });

    test('links to the source code in a new tab', () => {
        render(AppSidebar);

        const source = screen.getByText('Source code').closest('a');
        expect(source).toHaveAttribute('href', 'https://github.com/adurivault/buho');
        expect(source).toHaveAttribute('target', '_blank');
        expect(source).toHaveAttribute('rel', expect.stringContaining('noopener'));
    });

    describe('second level', () => {
        test('the module you are in opens onto its pages once it holds data', () => {
            dataStore.loaded.listening = true;
            render(AppSidebar);

            const pages = screen.getByRole('list', { name: 'Listening pages' });
            const links = within(pages).getAllByRole('link');
            expect(links.map((a) => a.getAttribute('href'))).toEqual([
                '/listening/guide',
                '/listening/explore',
                '/listening/others',
            ]);
            expect(within(pages).getByRole('link', { name: 'Guide' })).toHaveAttribute(
                'aria-current',
                'page'
            );
            expect(within(pages).getByRole('link', { name: 'Explore' })).not.toHaveAttribute(
                'aria-current'
            );
        });

        test('every page has its glyph', () => {
            dataStore.loaded.listening = true;
            render(AppSidebar);

            const pages = screen.getByRole('list', { name: 'Listening pages' });
            const explore = within(pages).getByRole('link', { name: 'Explore' });
            const guide = within(pages).getByRole('link', { name: 'Guide' });
            const others = within(pages).getByRole('link', { name: 'More charts' });
            expect(explore.querySelector('.lucide-layout-dashboard')).toBeTruthy();
            expect(guide.querySelector('.lucide-book-open')).toBeTruthy();
            expect(others.querySelector('.lucide-chart-no-axes-column')).toBeTruthy();
            expect(tooltip(guide)).toBe(
                'What a Spotify, Apple Music, Deezer or Last.fm export holds, then year by year'
            );
        });

        test('a module with nothing in it offers its guide, and its Explorer for the welcome', () => {
            // The guide's prose is there before any import; More charts would only
            // repeat the welcome, so it waits for data.
            render(AppSidebar);

            const pages = screen.getByRole('list', { name: 'Listening pages' });
            const links = within(pages).getAllByRole('link');
            expect(links.map((a) => a.getAttribute('href'))).toEqual([
                '/listening/guide',
                '/listening/explore',
            ]);
            expect(within(pages).getByRole('link', { name: 'Guide' })).toHaveAttribute(
                'aria-current',
                'page'
            );
        });

        test('a module with nothing in it holds back the pages that need data', () => {
            goTo('/messages/explore');
            render(AppSidebar);

            expect(link('Messages')).toHaveClass('active');
            const pages = screen.getByRole('list', { name: 'Messages pages' });
            expect(
                within(pages)
                    .getAllByRole('link')
                    .map((a) => a.getAttribute('href'))
            ).toEqual(['/messages/guide', '/messages/explore']);
        });

        test('only the group you are in opens', () => {
            dataStore.loaded.listening = true;
            dataStore.loaded.messages = true;
            render(AppSidebar);

            expect(screen.getByRole('list', { name: 'Listening pages' })).toBeInTheDocument();
            expect(screen.queryByRole('list', { name: 'Messages pages' })).toBeNull();
            expect(screen.queryByRole('list', { name: 'Across modules pages' })).toBeNull();
        });

        test('the pages across modules are listed with nothing loaded: they bring their own welcome', () => {
            goTo('/replay');
            render(AppSidebar);

            const replay = link('Replay');
            expect(replay).toHaveAttribute('aria-current', 'page');
            expect(replay).toHaveClass('active');
            expect(replay.querySelector('.lucide-circle-play')).toBeTruthy();
            expect(link('Calendar')).not.toHaveAttribute('aria-current');
            // On a phone the calendar stands for them all: it is marked while
            // you are on any of them.
            expect(link('Calendar')).toHaveClass('in-group');
            expect(screen.queryByRole('list', { name: 'Across modules pages' })).toBeNull();
        });

        test('a module with an Explorer and a guide opens on both', () => {
            dataStore.loaded.steps = true;
            goTo('/steps/explore');
            render(AppSidebar);

            expect(link('Steps')).toHaveClass('active');
            const pages = screen.getByRole('list', { name: 'Steps pages' });
            expect(
                within(pages)
                    .getAllByRole('link')
                    .map((a) => a.getAttribute('href'))
            ).toEqual(['/steps/guide', '/steps/explore']);
        });
    });

    describe('loaded state', () => {
        test('a module with no data is neither loaded nor active', () => {
            render(AppSidebar);

            expect(link('Steps')).not.toHaveClass('loaded');
            expect(link('Steps')).not.toHaveClass('active');
        });

        test('importing lights up that module, and only that one', () => {
            dataStore.loaded.steps = true;
            render(AppSidebar);

            expect(link('Steps')).toHaveClass('loaded');
            expect(link('Messages')).not.toHaveClass('loaded');
        });

        test('the tooltip says so, so the colour alone never has to carry it', () => {
            dataStore.loaded.steps = true;
            render(AppSidebar);

            expect(tooltip(link('Steps'))).toBe(
                'From Apple Health, Fitbit or Garmin Connect · data loaded'
            );
            expect(tooltip(link('Messages'))).toBe(
                'From WhatsApp, iMessage, Telegram, Messenger or Instagram'
            );
        });

        test('the active module is also marked loaded once it holds data', () => {
            // On /listening/guide Listening is the active one: the two states
            // are independent, and the CSS decides which wins.
            dataStore.loaded.listening = true;
            render(AppSidebar);

            expect(link('Listening')).toHaveClass('loaded');
            expect(link('Listening')).toHaveClass('active');
        });
    });
});
