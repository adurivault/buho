import type { Path } from '$app/types';
import type { IconName } from '#lib/components/icons.ts';

/**
 * The datasets Buho builds views on — one table, one route, one sidebar entry
 * each.
 *
 * This is the app's spine, not documentation: the sidebar renders from it, and
 * so do the panels of the /sources page. Keeping them on one list is what
 * makes that page a true legend for the sidebar — a module added to one shows
 * up in the other, in the same order and the same colour.
 *
 * What *feeds* each module is a separate question, answered in `catalog.ts`.
 */

export type ModuleId =
    | 'listening'
    | 'watching'
    | 'messages'
    | 'positions'
    | 'activity'
    | 'steps'
    | 'health'
    | 'photos';

export interface DataModule {
    id: ModuleId;
    /** The dataset's own name: /sources panel, module header, sidebar. */
    label: string;
    /** What to call it where there is no room for `label`. */
    shortLabel?: string;
    /** What lands in it, in one line. */
    blurb: string;
    /**
     * The heading of the module's welcome, the screen it shows while it holds
     * nothing: `subject` in the module's colour, then `rest`.
     * Descriptive on purpose — it names the data, it does not sell it.
     */
    heading: { subject: string; rest?: string };
    /**
     * What the module's explorer answers, as a visitor would ask it. Listed on
     * the welcome, so an empty module says what loading it is for. Each one is
     * answered by a view the explorer has, or it does not belong here; two good
     * ones beat three where the third is filler.
     */
    questions: string[];
    /**
     * The glyph for the dataset, in the sidebar and on its /sources panel.
     * It stands for the data, not whoever recorded it — Steps is footprints
     * everywhere, while Garmin's own triangle marks the *export* it comes from,
     * one row inside the panel.
     */
    icon: IconName;
    /**
     * Landing route: the module's guide, which reads before anything is
     * imported. Still needs `resolve()` — the app is served under a base path.
     */
    href: Path;
    /**
     * Its Explorer, every chart at once: the module's second page, and the one
     * a phone shows a poster for instead (`HandheldGate`).
     */
    explorer: Path;
    /**
     * Every route whose id starts with this prefix counts as being in this
     * module's section.
     *
     * It is `/${id}`: the URL names the data, never the company the export came
     * from — /listening rather than /spotify, /steps rather than /garmin. Which
     * service filled it is the import's business (see `catalog.ts`), and one
     * module can be fed by several.
     */
    section: `/${ModuleId}`;
    /**
     * Whether this module ships sample data to explore before importing
     * anything — see `lib/demo/load.ts`, which must have a builder for exactly
     * the modules flagged here.
     *
     * A module without one is a module somebody has to spend two days waiting
     * on an export to evaluate, so the flag is worth adding wherever a
     * defensible model can be written. It is not free: an invented history that
     * does not have the structure the charts look for makes a working app look
     * broken.
     */
    hasDemo?: boolean;
    /**
     * The module's guide, the scrolling narration, when it has one.
     *
     * Read where the Explorer is not offered — on a phone, the guide is the view
     * that still works, since it is read by scrolling rather than by pointing.
     */
    guide?: Path;
}

export const DATA_MODULES: DataModule[] = [
    {
        id: 'listening',
        label: 'Listening',
        blurb: 'Plays by artist, track, hour and day.',
        heading: { subject: 'Listening', rest: 'history' },
        questions: [
            'Which artists do you play the most?',
            'At what time of day do you listen?',
            'How often do you skip a track?',
        ],
        icon: 'music-note',
        href: 'listening/guide',
        explorer: 'listening/explore',
        section: '/listening',
        guide: 'listening/guide',
        hasDemo: true,
    },
    {
        id: 'watching',
        label: 'Watching',
        blurb: 'Series and films by title, hour and day.',
        heading: { subject: 'Series', rest: 'and films' },
        questions: [
            'Which series took the most of your time?',
            'How many episodes do you watch in a row?',
            'At what time do you start one?',
        ],
        icon: 'clapperboard',
        href: 'watching/guide',
        explorer: 'watching/explore',
        section: '/watching',
        guide: 'watching/guide',
        hasDemo: true,
    },
    {
        id: 'positions',
        label: 'Positions',
        blurb: 'Places, trips and routes.',
        heading: { subject: 'Location', rest: 'history' },
        questions: [
            'Where in the city do you spend your time?',
            'How much time have you spent in each city?',
        ],
        icon: 'map-pin',
        href: 'positions/guide',
        explorer: 'positions/explore',
        section: '/positions',
        hasDemo: true,
        guide: 'positions/guide',
    },
    {
        id: 'messages',
        label: 'Messages',
        blurb: 'Messages by conversation, person and hour.',
        heading: { subject: 'Conversations' },
        questions: ['Who do you write to the most?', 'Do you send more messages than you receive?'],
        icon: 'message',
        href: 'messages/guide',
        explorer: 'messages/explore',
        section: '/messages',
        guide: 'messages/guide',
        hasDemo: true,
    },
    {
        id: 'activity',
        label: 'Google activity',
        shortLabel: 'Activity',
        blurb: 'YouTube, Search and Maps history.',
        heading: { subject: 'Google activity' },
        questions: [
            'Which YouTube channels do you watch the most?',
            'Do you watch more than you search?',
        ],
        icon: 'google-activity',
        href: 'activity/guide',
        explorer: 'activity/explore',
        section: '/activity',
        guide: 'activity/guide',
        hasDemo: true,
    },
    {
        id: 'steps',
        label: 'Steps',
        blurb: 'Steps per day and per hour.',
        heading: { subject: 'Step', rest: 'counts' },
        questions: [
            'At what time of day do you walk the most?',
            'Do you walk more in summer than in winter?',
            'How many of your steps are running?',
            'Are you walking slower than you used to?',
        ],
        icon: 'footprints',
        href: 'steps/guide',
        explorer: 'steps/explore',
        section: '/steps',
        guide: 'steps/guide',
        hasDemo: true,
    },
    {
        id: 'health',
        label: 'Health',
        blurb: 'Heart rate, sleep, stress and breathing.',
        heading: { subject: 'Heart rate', rest: 'and stress' },
        questions: [
            'How does your heart rate change through the day?',
            'When are you most stressed?',
            'When do you fall asleep, and when do you wake up?',
        ],
        icon: 'heartbeat',
        href: 'health/guide',
        explorer: 'health/explore',
        section: '/health',
        guide: 'health/guide',
        hasDemo: true,
    },
    {
        id: 'photos',
        label: 'Photos',
        blurb: 'Photos by day, person and score.',
        heading: { subject: 'Photo', rest: 'library' },
        questions: [
            'Which of your photos does Apple rank best?',
            'Who appears in your photos, and with whom?',
        ],
        icon: 'image',
        href: 'photos/guide',
        explorer: 'photos/explore',
        section: '/photos',
        hasDemo: true,
    },
];

/**
 * The module with this id.
 *
 * Throws rather than returning undefined: every caller passes a literal, so a
 * miss is a typo, and a section header silently rendering nothing is worse than
 * a loud failure.
 */
export function moduleById(id: ModuleId): DataModule {
    const module = DATA_MODULES.find((candidate) => candidate.id === id);
    if (!module) throw new Error(`Unknown module "${id}"`);
    return module;
}

/** The module's name in a legend or on an axis. */
export function shortLabel(id: ModuleId): string {
    const { shortLabel: short, label } = moduleById(id);
    return short ?? label;
}
