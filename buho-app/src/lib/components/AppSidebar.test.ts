import { render, screen, within } from '@testing-library/svelte';
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import AppSidebar from './AppSidebar.svelte';
import { dataStore } from '#lib/stores/dataStore.svelte.ts';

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

function goTo(path: string) {
    page.url = new URL(`http://localhost${path}`);
    page.route = { id: path };
}

const link = (name: string) => screen.getByRole('link', { name });
const home = () => screen.getByText('Home').closest('a');

/** The tooltip line a link is described by. */
function tooltip(element: HTMLElement): string {
    const id = element.getAttribute('aria-describedby');
    return (id && document.getElementById(id)?.textContent) || '';
}

describe('AppSidebar', () => {
    beforeEach(() => goTo('/listening/guide'));

    afterEach(() => {
        dataStore.reset();
    });

    test('renders the home logo, the pages across modules and every module', () => {
        render(AppSidebar);

        expect(home()).toHaveAttribute('href', '/');
        expect(link('Across modules')).toHaveAttribute('href', '/calendar');
        // A module opens on its guide.
        expect(link('Listening')).toHaveAttribute('href', '/listening/guide');
        expect(link('Positions')).toHaveAttribute('href', '/positions/guide');
        expect(link('Messages')).toHaveAttribute('href', '/messages/guide');
    });

    test('has a theme toggle button and no collapse toggle', () => {
        render(AppSidebar);

        // The rail is a fixed 56px: it never folds away, so there is no control
        // for it. The one button is the theme toggle.
        expect(screen.getByLabelText('Toggle color theme')).toBeInTheDocument();
        expect(screen.getAllByRole('button')).toHaveLength(1);
        expect(screen.queryByLabelText(/collapse/i)).not.toBeInTheDocument();
    });

    test('highlights the group of the current route', () => {
        render(AppSidebar);

        expect(link('Listening')).toHaveClass('active');
        expect(home()).not.toHaveClass('active');
        expect(link('Across modules')).not.toHaveClass('active');
    });

    test('lists the groups in order, each saying what feeds it', () => {
        const { container } = render(AppSidebar);

        // Named after the dataset and pointing at whatever fills it. Positions
        // names four exports because a Garmin archive carries GPS tracks as
        // well as step counters — the reason no module is called "Garmin".
        const groups = [...container.querySelectorAll<HTMLElement>('nav a.nav-link')];
        expect(groups.map(tooltip)).toEqual([
            'Every module side by side',
            'From Last.fm, Spotify or Deezer',
            'From Google Timeline, Arc Timeline, Strava or Garmin Connect',
            'From WhatsApp, Messenger or Instagram',
            'From Google Takeout',
            'From Apple Health or Garmin Connect',
            'From Garmin Connect',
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

        const source = screen.getByText('Source code on GitHub').closest('a');
        expect(source).toHaveAttribute('href', 'https://github.com/adurivault/buho');
        expect(source).toHaveAttribute('target', '_blank');
        expect(source).toHaveAttribute('rel', expect.stringContaining('noopener'));
    });

    describe('second level', () => {
        test('the module you are in opens onto its pages once it holds data', () => {
            dataStore.loadUserData('listening');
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
            dataStore.loadUserData('listening');
            render(AppSidebar);

            const pages = screen.getByRole('list', { name: 'Listening pages' });
            const explore = within(pages).getByRole('link', { name: 'Explore' });
            const guide = within(pages).getByRole('link', { name: 'Guide' });
            const others = within(pages).getByRole('link', { name: 'Others' });
            expect(explore.querySelector('.lucide-layout-dashboard')).toBeTruthy();
            expect(guide.querySelector('.lucide-book-open')).toBeTruthy();
            expect(others.querySelector('.lucide-chart-no-axes-column')).toBeTruthy();
            expect(tooltip(guide)).toBe(
                'What a Spotify, Deezer or Last.fm export holds, then year by year'
            );
        });

        test('a module with nothing in it offers its guide, and its Explorer for the welcome', () => {
            // The guide's prose is there before any import; Others would only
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
            dataStore.loadUserData('listening');
            dataStore.loadUserData('messages');
            render(AppSidebar);

            expect(screen.getByRole('list', { name: 'Listening pages' })).toBeInTheDocument();
            expect(screen.queryByRole('list', { name: 'Messages pages' })).toBeNull();
            expect(screen.queryByRole('list', { name: 'Across modules pages' })).toBeNull();
        });

        test('the pages across modules open with nothing loaded: they bring their own welcome', () => {
            goTo('/replay');
            render(AppSidebar);

            expect(link('Across modules')).toHaveClass('active');
            const pages = screen.getByRole('list', { name: 'Across modules pages' });
            expect(within(pages).getByRole('link', { name: 'Calendar' })).toHaveAttribute(
                'href',
                '/calendar'
            );
            const replay = within(pages).getByRole('link', { name: 'Replay' });
            expect(replay).toHaveAttribute('href', '/replay');
            expect(replay).toHaveAttribute('aria-current', 'page');
            expect(replay.querySelector('.lucide-circle-play')).toBeTruthy();
        });

        test('a module with an Explorer and a guide opens on both', () => {
            dataStore.loadUserData('steps');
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
            dataStore.loadUserData('steps');
            render(AppSidebar);

            expect(link('Steps')).toHaveClass('loaded');
            expect(link('Messages')).not.toHaveClass('loaded');
        });

        test('the tooltip says so, so the colour alone never has to carry it', () => {
            dataStore.loadUserData('steps');
            render(AppSidebar);

            expect(tooltip(link('Steps'))).toBe(
                'From Apple Health or Garmin Connect · data loaded'
            );
            expect(tooltip(link('Messages'))).toBe('From WhatsApp, Messenger or Instagram');
        });

        test('the active module is also marked loaded once it holds data', () => {
            // On /listening/guide Listening is the active one: the two states
            // are independent, and the CSS decides which wins.
            dataStore.loadUserData('listening');
            render(AppSidebar);

            expect(link('Listening')).toHaveClass('loaded');
            expect(link('Listening')).toHaveClass('active');
        });
    });
});
