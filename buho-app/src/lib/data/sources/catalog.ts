import type { IconName } from '#lib/components/icons.ts';
import type { Network } from '#lib/types/messages.ts';
import { DATA_MODULES, type DataModule, type ModuleId } from '../modules';

/**
 * The two axes of what Buho reads, described once for the /sources page.
 *
 * Sources and modules are deliberately not the same list: one export can feed
 * two modules (a Garmin archive carries both GPS tracks and step counters) and
 * one module can be fed by several exports (positions come from Google and from
 * a watch; conversations from several different services). The /sources page is
 * the one place that relationship is stated in full.
 *
 * This is documentation, not routing — the parsers in `SOURCE_PARSERS` decide
 * what is actually read. `parserIds` ties each row back to the modules doing the
 * work, and `catalog.test.ts` fails if the two drift apart.
 */

/** Where to request an export, when the provider has a page for it. */
export interface ExportLink {
    href: string;
    /** What the button says: "Open Strava". Short, since the steps under it say the rest. */
    label: string;
    /**
     * The address opens an app that only an iPhone has, so it is offered on one
     * and left out everywhere else, where it would lead nowhere.
     */
    iphoneApp?: boolean;
}

/**
 * How long you wait before the export is in your hands, as a sortable tier.
 *
 * {@link CatalogSource.delay} says it in words and is what people read; this
 * says it in an order, and exists because the onboarding funnel has to lead with
 * the exports you can get in one sitting. The gap is not a detail — a WhatsApp
 * chat is on your disk in seconds, and the exports you have to request come back
 * days later, whatever the provider's own worst case says.
 *
 * `instant` means the provider makes you wait for nothing — you fetch it
 * yourself, in the same sitting.
 */
export type ExportWait = 'instant' | 'minutes' | 'hours' | 'days';

/** Soonest first. The funnel's source list is sorted on this. */
export const EXPORT_WAIT_ORDER: ExportWait[] = ['instant', 'minutes', 'hours', 'days'];

/**
 * One of the downloads an export is split across: what it holds, where to ask
 * for it, and what to do there.
 */
export interface GuideDownload {
    /** What this download holds that the other does not, in a few words. */
    title: string;
    /** One sentence on what it covers. */
    body: string;
    link: ExportLink;
    /** What to do on that page, up to the request. */
    steps: string[];
}

/**
 * How to actually get this export, in the stages every export goes
 * through: get it out of the service, wait for it (or carry it over from the
 * phone), drop it into Buho.
 *
 * Lives on the catalog row rather than in the import dialog because the dialog
 * shows whichever guide you ask for — there is one drop zone for every
 * source, so no per-service dialog to hold the prose.
 *
 * `steps`, `warning`, `dropNote`, the `body` fields and the `note` fields are
 * rendered with `{@html}` for their inline emphasis, so they must stay
 * literals: never anything derived from user data.
 */
export interface SourceGuide {
    /** One or two sentences on what this export is, before the stages. */
    intro: string;
    /**
     * What a reader has to understand about the service before the steps make
     * sense — a feature they may never have turned on, a change in how it
     * stores things. Three short points at most; `catalog.test.ts` holds it to
     * that.
     */
    background?: { title: string; points: string[] };
    /** The first stage's heading, in this export's terms: "Request it from Spotify". */
    get: string;
    /**
     * What to do on the provider's side, in order, up to the request — the
     * settings that make the export usable included, each in the step where it
     * is set. Waiting for the file and dropping it are stages of their own.
     */
    steps: string[];
    /**
     * Where the steps differ by device. Used by Google Timeline, whose export
     * moved into the phone's own settings and sits in a different place on each
     * platform; `steps` is then empty and these replace it.
     */
    platforms?: Array<{ id: string; label: string; steps: string[] }>;
    /**
     * The downloads a service splits its data across, each with its own page
     * and steps; `steps` is then empty and these replace it, along with the
     * source's `link`. Messenger is the case: since Meta turned on end-to-end
     * encryption, the standard export stops at the switchover date.
     */
    downloads?: GuideDownload[];
    /** The one mistake made while asking for it, said under the first stage. */
    warning?: string;
    /**
     * The second stage: what stands between the request and the file in hand.
     * The title says how long, since that is all most readers need of it; the
     * body only what the title leaves out. Absent when nothing stands between:
     * a library already on the disk goes from found to dropped.
     */
    wait?: { title: string; body?: string };
    /** The one thing to know when handing the file over, beside the drop zone. */
    dropNote?: string;
}

/** One export you can hand to Buho. */
export interface CatalogSource {
    id: string;
    label: string;
    /**
     * The sentence a search result shows under this source's page title.
     *
     * Written out rather than assembled from {@link request}, {@link format} and
     * {@link delay}: those are labels, capitalised to stand alone, and stitched
     * into one sentence they read as a form. Within 160 characters, past which
     * results cut it off — `catalog.test.ts` holds every row to that.
     */
    metaDescription: string;
    /**
     * The registered parsers that claim this source's files.
     *
     * Not one-to-one either way: Messenger and Instagram share a parser (their
     * archives are byte-for-byte the same schema), and Messenger has a second one
     * for converted exports.
     */
    parserIds: string[];
    /** The glyph standing for this source on /sources and in the import dialog. */
    icon: IconName;
    /**
     * For the messaging services, which share one glyph and one module:
     * refines {@link icon} down to the individual service.
     */
    network?: Network;
    /** The export to ask for, in the provider's own wording. */
    request: string;
    /** What actually reaches your disk. */
    format: string;
    /** How long the provider takes to send it. */
    delay: string;
    /** The same answer as {@link delay}, in an order the funnel can sort on. */
    wait: ExportWait;
    /**
     * The export is made in the phone's own apps rather than requested from a
     * website. On a phone these lead the list: they are the ones a visitor can
     * finish in the same sitting, on the device already in their hand.
     */
    madeOnPhone?: boolean;
    /** The modules it feeds. */
    fills: ModuleId[];
    /**
     * For a source that is no export at all but an app's own files on disk —
     * Apple Photos' library: what the welcome calls it where it would say "the
     * export", and where it is found. Nothing is requested, so nothing is waited
     * for.
     */
    local?: { name: string; where: string };
    link?: ExportLink;
    /** How to obtain it: the import dialog, onboarding and the source page all show it. */
    guide: SourceGuide;
}

/** Meta's one form, asked for by Messenger twice and by Instagram once. */
const META_SETTINGS =
    'Set <strong>Format</strong> to <strong>JSON</strong>, <strong>Date range</strong> to <strong>All time</strong> (the default is only the last few months) and <strong>Media quality</strong> to <strong>Low</strong>.';

export const CATALOG_SOURCES: CatalogSource[] = [
    {
        id: 'spotify',
        label: 'Spotify',
        metaDescription:
            'Request your Spotify extended streaming history — every play since your first, in about a day — and chart it in your browser. Nothing leaves your device.',
        icon: 'spotify',
        parserIds: ['spotify-json'],
        request: 'Extended streaming history',
        format: '.json files, in a .zip',
        delay: 'Around 24 hours',
        wait: 'hours',
        fills: ['listening'],
        link: {
            href: 'https://www.spotify.com/account/privacy/',
            label: 'Open Spotify',
        },
        guide: {
            intro: 'Spotify offers two exports on the same privacy page. Buho needs the extended streaming history, which covers every play since the account was created.',
            get: 'Request it from Spotify',
            steps: [
                'Scroll to <strong>Download your data</strong> and tick <strong>Extended streaming history</strong>, not <strong>Account data</strong>, which only covers the last year.',
                'Click <strong>Request data</strong>, then confirm in the email Spotify sends.',
            ],
            wait: {
                title: 'Wait for the email, usually about a day',
                body: 'It can take up to 30 days.',
            },
            dropNote:
                'The zip also holds account files. Buho skips them, so you can drop it as is.',
        },
    },
    {
        id: 'apple-music',
        label: 'Apple Music',
        metaDescription:
            'Request your Apple Music play history from Apple, a few days away, and chart every song and every skip in your browser. Nothing leaves your device.',
        icon: 'apple-music',
        parserIds: ['apple-music'],
        request: 'Apple Media Services information',
        format: '.csv files, in a .zip inside a .zip',
        delay: 'Up to a week',
        wait: 'days',
        fills: ['listening'],
        link: { href: 'https://privacy.apple.com/', label: 'Open Apple’s privacy page' },
        guide: {
            intro: 'Apple hands over the data of an Apple account one part at a time. The one called Apple Media Services information has every song you played on Apple Music, with when, on what and how it ended.',
            get: 'Request it from Apple',
            steps: [
                'Sign in and choose <strong>Request a copy of your data</strong>.',
                'Tick <strong>Apple Media Services information</strong> and nothing else. Buho reads no other part.',
                'Pick a maximum file size and confirm. The music takes a few megabytes.',
            ],
            wait: {
                title: 'Wait for the email, up to seven days',
                body: 'Apple checks that the request is yours first. The link is on the same page once it is ready.',
            },
            dropNote:
                'Drop the <code>.zip</code> without unzipping it. The list of plays has no artists in it, so Buho finds them in the other music files of the zip. If you watch Apple TV, it is in the same zip and goes to the Watching pages. Purchases, apps and the rest are never opened.',
        },
    },
    {
        id: 'deezer',
        label: 'Deezer',
        metaDescription:
            'Request your Deezer listening history — one .xlsx workbook, a few days away — and chart it in your browser. Nothing leaves your device.',
        icon: 'deezer',
        parserIds: ['deezer-xlsx'],
        request: 'My personal data',
        format: 'One .xlsx workbook',
        delay: 'A few days',
        wait: 'days',
        fills: ['listening'],
        link: {
            href: 'https://www.deezer.com/account/personal_data',
            label: 'Open Deezer',
        },
        guide: {
            intro: 'Deezer sends a single spreadsheet with all the data it holds on you. Buho reads the listening history sheet.',
            get: 'Request it from Deezer',
            steps: ['Request your personal data. There are no options to set.'],
            warning:
                'Deezer&rsquo;s history is <strong>partial</strong>. Expect a few thousand plays, with whole years missing.',
            wait: {
                title: 'Wait for the email, usually a few days',
            },
        },
    },
    {
        id: 'lastfm',
        label: 'Last.fm',
        metaDescription:
            'Export your Last.fm scrobbles as JSON in seconds — no login, no API key — and chart them in your browser. Nothing leaves your device.',
        icon: 'lastfm',
        parserIds: ['lastfm-json'],
        request: 'Scrobbles, as JSON, from the community export tool',
        format: 'One .json file',
        delay: 'Immediate',
        wait: 'instant',
        fills: ['listening'],
        link: {
            href: 'https://mainstream.ghan.nl/export.html',
            label: 'Open the export tool',
        },
        guide: {
            intro: 'Last.fm has no export of its own. A community tool downloads your scrobbles through the public API. It needs no login or API key.',
            get: 'Export it with the community tool',
            steps: [
                'Open the tool and enter your <strong>Last.fm username</strong>.',
                'Pick <strong>Scrobbles</strong> and <strong>JSON</strong>, not CSV or XML, then click <strong>Go</strong>.',
            ],
            wait: {
                title: 'Wait for the tool to finish',
                body: "Keep the page open. It fetches 200 scrobbles per request, so a long history takes a few minutes. Then save the file, named <code class='text-xs'>scrobbles-&lt;user&gt;-&lt;number&gt;.json</code>.",
            },
            dropNote:
                'The number in the filename marks where the export stopped. Enter it in the tool later to fetch only newer scrobbles, then drop the new file too. Buho removes the overlap, with Spotify and Deezer as well: a song scrobbled from one of them counts once.',
        },
    },
    {
        id: 'netflix',
        label: 'Netflix',
        metaDescription:
            'Request your Netflix viewing history, every episode and film to the minute, and chart it in your browser. Nothing leaves your device.',
        icon: 'netflix',
        parserIds: ['netflix'],
        request: 'Your personal information, from your account',
        format: '.csv files, in a .zip',
        delay: 'A few days, 30 at most',
        wait: 'days',
        fills: ['watching'],
        link: { href: 'https://www.netflix.com/account/getmyinfo', label: 'Open Netflix' },
        guide: {
            intro: 'Netflix keeps every title you started, with the time, the length and the device, for every profile of the account. The viewing activity page of a profile also has a download, but that one is only titles and dates, without times: Buho needs the whole export.',
            get: 'Request it from Netflix',
            steps: [
                'Sign in as the <strong>account owner</strong>, on a computer.',
                'Click <strong>Submit request</strong>, then confirm in the email Netflix sends.',
            ],
            wait: {
                title: 'Wait for the email, up to 30 days',
                body: 'It is usually a matter of days. The email leads back to the page, where the zip is ready to download.',
            },
            dropNote:
                'Drop the <code>.zip</code> as it is. Buho reads <code>ViewingActivity.csv</code> and skips the rest. If the account is shared, <strong>Add more</strong>, at the top of the Watching pages, is where you then pick the profiles to count.',
        },
    },
    {
        id: 'prime-video',
        label: 'Prime Video',
        metaDescription:
            'Request your Prime Video viewing history from Amazon, every episode and film to the second, and chart it in your browser. Nothing leaves your device.',
        icon: 'prime-video',
        parserIds: ['prime-video'],
        request: 'Your Prime Video data, from Amazon',
        format: '.csv files, in a .zip',
        delay: 'A few days, 30 at most',
        wait: 'days',
        fills: ['watching'],
        link: {
            href: 'https://www.amazon.com/gp/privacycentral/dsar/preview.html',
            label: 'Open Amazon’s data request',
        },
        guide: {
            intro: 'Amazon hands over what it has on you one category at a time. The one for Prime Video has every title you played, with the time, the length and the device. The watch history in your Prime Video settings has no download, and only days.',
            get: 'Request it from Amazon',
            steps: [
                'Sign in on the Amazon of your own country. The page is at the same address on each.',
                'Pick <strong>Prime Video</strong> in the list and nothing else. Buho reads no other part.',
                'Click <strong>Submit request</strong>, then confirm in the email Amazon sends.',
            ],
            wait: {
                title: 'Wait for the email, up to 30 days',
                body: 'It is usually a matter of days. The email leads to a page with the files.',
            },
            dropNote:
                'Drop the <code>.zip</code> as it is, or every one of them if there are several. Buho reads <code>Viewing History.csv</code> and skips the rest. The city, the postcode and the internet provider in it are never read.',
        },
    },
    {
        id: 'apple-tv',
        label: 'Apple TV',
        metaDescription:
            'Request what you watched on Apple TV from Apple, a few days away, and chart every episode and film in your browser. Nothing leaves your device.',
        icon: 'apple-tv',
        parserIds: ['apple-tv'],
        request: 'Apple Media Services information',
        format: '.csv files, in a .zip inside a .zip',
        delay: 'Up to a week',
        wait: 'days',
        fills: ['watching'],
        link: { href: 'https://privacy.apple.com/', label: 'Open Apple’s privacy page' },
        guide: {
            intro: 'What you watched on Apple TV comes with the same request as Apple Music, the one called Apple Media Services information: Apple’s own series, and the films you bought or rented. If you have that export already, there is nothing more to ask for.',
            get: 'Request it from Apple',
            steps: [
                'Sign in and choose <strong>Request a copy of your data</strong>.',
                'Tick <strong>Apple Media Services information</strong> and nothing else. Buho reads no other part.',
                'Pick a maximum file size and confirm.',
            ],
            wait: {
                title: 'Wait for the email, up to seven days',
                body: 'Apple checks that the request is yours first. The link is on the same page once it is ready.',
            },
            dropNote:
                'Drop the <code>.zip</code> without unzipping it. Buho reads <code>Video Play Activity.csv</code>, and your Apple Music plays if there are any. What you watch in other companies’ apps is not in it with a time and a length, even when it shows in the TV app.',
        },
    },
    {
        id: 'google-timeline',
        label: 'Google Timeline',
        metaDescription:
            'Export your Google Timeline location history from your phone (it left Takeout) and map every visit in your browser. Nothing leaves your device.',
        icon: 'map-pin',
        parserIds: ['google-timeline'],
        request: 'Export Timeline data, from the phone',
        format: 'Timeline.json (or location-history.json)',
        delay: 'Immediate',
        wait: 'instant',
        madeOnPhone: true,
        fills: ['positions'],
        guide: {
            intro: 'Timeline is a Google Maps feature that records the places you visit and the routes between them.',
            background: {
                title: 'About Timeline',
                points: [
                    'It is off by default. Once you turn it on, in Google Maps &rarr; your profile &rarr; <strong>Your Timeline</strong>, your phone keeps recording your location.',
                    'Google used to store it on its servers, and Takeout could export it. It is now stored <strong>on your phone only</strong>, so you export it from the phone.',
                    'It starts on the day you turn it on. A new Timeline deletes data older than <strong>3 months</strong> unless you turn off auto-delete in its settings.',
                ],
            },
            get: 'Export it from your phone',
            steps: [],
            platforms: [
                {
                    id: 'android',
                    label: 'Android',
                    steps: [
                        "Open your phone's <strong>Settings</strong> app (not Google Maps).",
                        'Go to <strong>Location</strong> → <strong>Location services</strong> → <strong>Timeline</strong>. Pick your Google account if asked.',
                        'Tap <strong>Export Timeline data</strong> and choose where to save the file.',
                    ],
                },
                {
                    id: 'ios',
                    label: 'iPhone',
                    steps: [
                        'Open <strong>Google Maps</strong> and tap your <strong>profile picture</strong> in the top right.',
                        'Tap <strong>Your Timeline</strong>.',
                        'Tap <strong>⋮</strong> in the top right, then <strong>Location &amp; privacy settings</strong>.',
                        'Tap <strong>Export Timeline data</strong>.',
                    ],
                },
            ],
            warning: "Menu names follow your phone's language and change between versions.",
            wait: {
                title: 'Send it to your computer',
                body: "Use email, Drive, AirDrop or a cable. The file is called <code class='text-xs'>Timeline.json</code> or <code class='text-xs'>location-history.json</code>.",
            },
        },
    },
    {
        id: 'arc',
        label: 'Arc Timeline',
        metaDescription:
            'Export your Arc Timeline history from the iPhone — every visit and trip, a point every few seconds — and map it in your browser. Nothing leaves your device.',
        icon: 'arc',
        parserIds: ['arc'],
        request: 'JSON export, from the app',
        format: 'One .json.gz file per month, or per day',
        delay: 'Immediate',
        wait: 'instant',
        madeOnPhone: true,
        fills: ['positions'],
        guide: {
            intro: 'Arc Timeline is an iPhone app that records the places you visit and the trips between them, with a location every few seconds.',
            get: 'Export it from Arc',
            steps: [
                'Open <strong>Arc Timeline</strong> and go to its <strong>settings</strong>.',
                'Find the <strong>exports</strong> and choose <strong>JSON</strong>. Arc writes one file per month, or per day, to iCloud Drive.',
            ],
            warning: 'Menu names change between versions of the app.',
            wait: {
                title: 'Send it to your computer',
                body: "Open the folder in iCloud Drive on your computer, or use AirDrop. Each file is named after its month, like <code class='text-xs'>2025-03.json.gz</code>.",
            },
            dropNote:
                'Drop the whole folder. The <code>.gz</code> files are read as they are, and unzipped <code>.json</code> ones work too. Daily and monthly files of the same days are counted once.',
        },
    },
    {
        id: 'dawarich',
        label: 'Dawarich',
        metaDescription:
            'Export your location history from Dawarich, the whole account or one period as GeoJSON, and map it in your browser. Nothing leaves your device.',
        icon: 'dawarich',
        parserIds: ['dawarich'],
        request: 'Export my data, from the account settings',
        format: 'One .zip, or a GeoJSON file for a single period',
        delay: 'A few minutes',
        wait: 'minutes',
        fills: ['positions'],
        guide: {
            intro: 'Dawarich is an open-source location history that many people host themselves. A phone app sends it a position every few seconds while you move. Buho reads those positions and works out the trips and the stays from them.',
            get: 'Export it from Dawarich',
            steps: [
                'Open your <strong>account settings</strong>.',
                'Under <strong>Data tools</strong>, click <strong>Export my data</strong>.',
            ],
            wait: {
                title: 'Wait for the export to finish',
                body: "A few minutes for years of positions. Dawarich notifies you, and lists the file on its <strong>Exports</strong> page as <code class='text-xs'>user_data_export_&lt;date&gt;.zip</code>.",
            },
            dropNote:
                'Drop the zip as it is. If you once imported a Google Timeline into Dawarich, Buho reads the original file kept in the zip rather than Dawarich&rsquo;s copy. For a single period, <strong>Points</strong> &rarr; <strong>Export</strong> &rarr; <strong>GeoJSON</strong> works too, but not GPX.',
        },
    },
    {
        id: 'google-activity',
        label: 'Google Takeout',
        metaDescription:
            'Export Google My Activity from Takeout as JSON — YouTube, Search, Maps and more — and chart every entry in your browser. Nothing leaves your device.',
        icon: 'google-activity',
        parserIds: ['google-activity'],
        request: 'My Activity, as JSON',
        format: '.json files, in a .zip',
        delay: 'Minutes to hours',
        wait: 'minutes',
        fills: ['activity'],
        link: { href: 'https://takeout.google.com/settings/takeout', label: 'Open Google Takeout' },
        guide: {
            intro: 'Takeout exports the data of every Google service. Buho reads "My Activity", in JSON.',
            get: 'Request it from Google Takeout',
            steps: [
                'Click <strong>Deselect all</strong>, then tick <strong>My Activity</strong>. Buho ignores the rest of a Takeout.',
                'Click <strong>Multiple formats</strong> on that row and set <strong>Activity records</strong> to <strong>JSON</strong>.',
                'Under <strong>All activity data included</strong>, keep everything or pick YouTube, Search and Maps.',
                'Request the export.',
            ],
            wait: {
                title: 'Wait for the email, from a few minutes to a few hours',
            },
            dropNote:
                'A large Takeout comes as several zip files. Download all of them and drop them together, zipped or unzipped.',
        },
    },
    {
        id: 'messenger',
        label: 'Messenger',
        metaDescription:
            'Export your Messenger chats as JSON, encrypted conversations included, and chart every thread in your browser. Nothing leaves your device.',
        icon: 'message',
        parserIds: ['meta-json', 'normalized-json'],
        network: 'messenger',
        request: 'Download your information → Messages, as JSON',
        format: 'message_1.json files, in one or more .zip',
        delay: 'Hours',
        wait: 'hours',
        fills: ['messages'],
        guide: {
            intro: 'Messenger conversations come in two downloads. Buho merges them.',
            background: {
                title: 'Why two downloads',
                points: [
                    'Since late 2023, Meta has been switching Messenger chats to <strong>end-to-end encryption</strong>. Meta can no longer read those messages. They are kept in your <strong>secure storage</strong>, protected by your PIN.',
                    'Meta&rsquo;s usual export only contains what it can read: messages from before each chat switched, and group chats. The rest comes from a separate export of the secure storage.',
                ],
            },
            get: 'Request two downloads from Meta',
            steps: [],
            downloads: [
                {
                    title: 'Encrypted chats',
                    body: 'One-to-one chats since they switched to encryption, between late 2023 and 2024 depending on the account.',
                    link: {
                        href: 'https://www.messenger.com/secure_storage/dyi',
                        label: 'Open Messenger',
                    },
                    steps: [
                        'Unlock the form with your <strong>Messenger PIN</strong>, the one you set up for encrypted chats.',
                        META_SETTINGS,
                        'Request the download.',
                    ],
                },
                {
                    title: 'Older chats and groups',
                    body: 'Messages from before the switch, and group chats.',
                    link: {
                        href: 'https://accountscenter.facebook.com/info_and_permissions/dyi',
                        label: 'Open Accounts Center',
                    },
                    steps: [
                        'Choose <strong>Some of your information</strong> &rarr; <strong>Messages</strong>.',
                        META_SETTINGS,
                        'Request the download.',
                    ],
                },
            ],
            wait: {
                title: 'Wait for both emails, usually a few hours',
                body: 'The usual export takes a few minutes, the encrypted one a few hours.',
            },
            dropNote:
                'Large exports come as several zip files. Download all of them from both requests and drop them together.',
        },
    },
    {
        id: 'instagram',
        label: 'Instagram',
        metaDescription:
            'Export your Instagram DMs as JSON from the Accounts Center and chart every conversation in your browser. Nothing leaves your device.',
        icon: 'message',
        parserIds: ['meta-json'],
        network: 'instagram',
        request: 'Download your information → Messages, as JSON',
        format: 'message_1.json files, in one or more .zip',
        delay: 'Hours',
        wait: 'hours',
        fills: ['messages'],
        link: {
            href: 'https://accountscenter.instagram.com/info_and_permissions/dyi/',
            label: 'Open Instagram',
        },
        guide: {
            intro: 'Instagram uses the same export form as Messenger, in the Accounts Center. Buho tells the two apart.',
            get: 'Request it from Instagram',
            steps: [
                'Choose <strong>Download or transfer information</strong>, then your Instagram account.',
                'Select <strong>Some of your information</strong> and tick <strong>Messages</strong>. Anything else you tick is ignored.',
                META_SETTINGS,
                'Request the download.',
            ],
            wait: {
                title: 'Wait for the email, usually a few hours',
            },
            dropNote:
                'Large exports come as several zip files. Download all of them and drop them together, zipped or unzipped. Keep the folder structure, which Buho uses to recognise Instagram.',
        },
    },
    {
        id: 'whatsapp',
        label: 'WhatsApp',
        metaDescription:
            'Export a WhatsApp chat from your phone in seconds, without media, and chart who said what and when in your browser. Nothing leaves your device.',
        icon: 'message',
        parserIds: ['whatsapp-text'],
        network: 'whatsapp',
        request: 'Export chat → Without media, one conversation at a time',
        format: '.txt, one per conversation',
        delay: 'Immediate',
        wait: 'instant',
        madeOnPhone: true,
        fills: ['messages'],
        guide: {
            intro: 'WhatsApp exports one conversation at a time, from the phone app.',
            get: 'Export each chat from your phone',
            steps: [
                'Open a conversation and tap its name at the top.',
                'Tap <strong>Export chat</strong>, then <strong>Without media</strong>.',
                'Repeat for each conversation you want.',
            ],
            wait: {
                title: 'Send them to your computer',
                body: "Use email, AirDrop or a cloud drive. Each conversation is a <code class='text-xs'>.txt</code> file.",
            },
            dropNote: 'You can drop all the files at once.',
        },
    },
    {
        id: 'telegram',
        label: 'Telegram',
        metaDescription:
            'Export your Telegram chats as JSON from Telegram Desktop, without media, and chart every conversation in your browser. Nothing leaves your device.',
        icon: 'message',
        parserIds: ['telegram-json'],
        network: 'telegram',
        request: 'Export Telegram data → Machine-readable JSON, from Telegram Desktop',
        format: 'One result.json, in a folder',
        delay: 'A few minutes',
        wait: 'minutes',
        fills: ['messages'],
        link: { href: 'https://desktop.telegram.org/', label: 'Get Telegram Desktop' },
        guide: {
            intro: 'Telegram exports all your chats at once from its computer app, Telegram Desktop. The phone apps have no export.',
            get: 'Export it from Telegram Desktop',
            steps: [
                'Open <strong>Settings</strong> &rarr; <strong>Advanced</strong> &rarr; <strong>Export Telegram data</strong>.',
                'Keep <strong>Account information</strong> ticked, which tells Buho which messages are yours, and tick <strong>Personal chats</strong> and <strong>Private groups</strong>. Buho leaves out channels and bots.',
                'Untick photos, videos, voice messages and the other media. Buho only reads the text.',
                'Set the format to <strong>Machine-readable JSON</strong>, not HTML, and click <strong>Export</strong>.',
            ],
            warning:
                'Telegram may ask you to allow the export from your phone first. If you only just signed in on this computer, it can make you wait 24 hours.',
            wait: {
                title: 'Wait for the export to finish',
                body: "Without media it takes a few minutes. Telegram Desktop saves a folder named <code class='text-xs'>DataExport_&lt;date&gt;</code> holding <code class='text-xs'>result.json</code>.",
            },
            dropNote:
                'Drop the folder, or just <code>result.json</code>. A single chat works too: open its <strong>&vellip;</strong> menu, choose <strong>Export chat history</strong> and set the format to JSON.',
        },
    },
    {
        id: 'imessage',
        label: 'iMessage',
        metaDescription:
            'Copy the Messages database off your Mac, iMessage and SMS in one file, and chart every conversation in your browser. Nothing leaves your device.',
        icon: 'message',
        parserIds: ['imessage'],
        network: 'imessage',
        request: 'Nothing to request: a copy of the Messages database, on your Mac',
        format: 'chat.db, with chat.db-wal beside it',
        delay: 'Immediate',
        wait: 'instant',
        fills: ['messages'],
        local: {
            name: 'Messages database',
            where: 'From the Messages folder in your Mac’s Library. Drop chat.db and chat.db-wal together.',
        },
        guide: {
            intro: 'Apple has no export for Messages. Your Mac keeps every conversation in one database file, chat.db, and Buho reads a copy of it. SMS and RCS messages are in it too.',
            background: {
                title: 'Before you copy it',
                points: [
                    'The Mac only holds what Messages shows there. To bring in the phone&rsquo;s history, turn on <strong>Messages in iCloud</strong> on both the Mac and the iPhone.',
                    'There are no names in the file. People appear as their phone number or email address, and groups by the name you gave them.',
                    'No Mac? An <strong>unencrypted</strong> iPhone backup holds the same database, under another name.',
                ],
            },
            get: 'Copy the database',
            steps: [],
            platforms: [
                {
                    id: 'mac',
                    label: 'Mac',
                    steps: [
                        'Quit <strong>Messages</strong>, so it writes its latest messages into the file.',
                        'In the Finder, press <kbd>⇧⌘G</kbd>, type <code>~/Library/Messages</code> and press Enter.',
                        'Copy <strong>chat.db</strong> to your Desktop, and <strong>chat.db-wal</strong> with it if it is there.',
                    ],
                },
                {
                    id: 'iphone-backup',
                    label: 'iPhone backup',
                    steps: [
                        'Connect the iPhone and select it in the Finder sidebar (iTunes on Windows). Turn off <strong>Encrypt local backup</strong>, then click <strong>Back Up Now</strong>.',
                        'In the Finder, press <kbd>⇧⌘G</kbd>, type <code>~/Library/Application Support/MobileSync/Backup</code>, press Enter and open your backup&rsquo;s folder.',
                        'In its <code>3d</code> folder, copy the file named <code>3d0d7e5fb2ce288813306e4d4636395e047a3d28</code> to your Desktop. That is the database.',
                    ],
                },
            ],
            warning:
                'If macOS says you don&rsquo;t have permission to open the folder, give the Finder <strong>Full Disk Access</strong> in System Settings &rarr; Privacy &amp; Security. You can take it back once the file is copied.',
            dropNote:
                'Drop <code>chat.db</code> and <code>chat.db-wal</code> together. The second holds the newest messages until Messages folds them into the first.',
        },
    },
    {
        id: 'garmin',
        label: 'Garmin Connect',
        metaDescription:
            'Export all your Garmin watch data — steps, heart rate, sleep, GPS tracks — from Garmin Connect and chart it in your browser. Nothing leaves your device.',
        icon: 'garmin',
        parserIds: ['garmin'],
        request: 'Account → Data Management → Export Your Data',
        format: '~10,000 .fit files, in a .zip inside a .zip',
        delay: 'A few hours',
        wait: 'hours',
        fills: ['positions', 'steps', 'health'],
        link: {
            href: 'https://www.garmin.com/account/datamanagement/exportdata/',
            label: 'Open Garmin',
        },
        guide: {
            intro: 'One request exports everything your watch recorded, including steps, heart rate, sleep and the GPS tracks of your activities.',
            get: 'Request it from Garmin Connect',
            steps: [
                'Sign in at <strong>garmin.com</strong> and open <strong>Account</strong> → <strong>Data Management</strong>.',
                'Choose <strong>Export Your Data</strong> and confirm.',
            ],
            wait: {
                title: 'Wait for the email, usually a few hours',
            },
            dropNote:
                'Drop the <code>.zip</code> without unzipping it. It holds about ten thousand <code>.fit</code> files, so reading takes a few seconds.',
        },
    },
    {
        id: 'fitbit',
        label: 'Fitbit',
        metaDescription:
            'Export your Fitbit data from Google Takeout — heart rate, sleep stages, steps by the minute — and chart it in your browser. Nothing leaves your device.',
        icon: 'fitbit',
        parserIds: ['fitbit'],
        request: 'Fitbit, from Google Takeout',
        format: 'Thousands of .json and .csv files, in a .zip',
        delay: 'Minutes to hours',
        wait: 'minutes',
        fills: ['steps', 'health'],
        link: { href: 'https://takeout.google.com/settings/takeout', label: 'Open Google Takeout' },
        guide: {
            intro: 'Fitbit belongs to Google, and its data comes from Google Takeout. The export has the heart rate every few seconds, the steps of every minute and every night with its stages.',
            get: 'Request it from Google Takeout',
            steps: [
                'Sign in with the Google account your Fitbit uses.',
                'Click <strong>Deselect all</strong>, then tick <strong>Fitbit</strong>. It can also be listed as <strong>Google Health</strong>.',
                'Request the export.',
            ],
            wait: {
                title: 'Wait for the email, from a few minutes to a few hours',
            },
            dropNote:
                'Drop the <code>.zip</code> files as they are, all of them if there are several. Fitbit writes the heart rate and the steps without saying where you were, so a trip abroad is shown at the time it was at home.',
        },
    },
    {
        id: 'oura',
        label: 'Oura',
        metaDescription:
            'Export your Oura ring data — every night stage by stage, heart rate and its variability — and chart it in your browser. Nothing leaves your device.',
        icon: 'oura',
        parserIds: ['oura'],
        request: 'Export data, from your Oura account',
        format: '.csv files, in a .zip',
        delay: 'Up to ten days',
        wait: 'days',
        fills: ['health'],
        link: { href: 'https://membership.ouraring.com/data-export', label: 'Open Oura' },
        guide: {
            intro: 'Oura exports everything the ring sent to your account. Buho reads your nights, your heart rate and its variability. The export only has a total a day for the steps, so they are left out.',
            get: 'Request it from Oura',
            steps: [
                'Sign in with the email address of your Oura account. No membership is needed.',
                'Under <strong>Export data</strong>, choose <strong>Request your data</strong>.',
            ],
            wait: {
                title: 'Wait for the email, up to ten days',
                body: 'The zip is then on the same page.',
            },
            dropNote:
                'Drop the <code>.zip</code> as it is. Of its forty or so files, Buho reads <code>sleepmodel.csv</code> and <code>heartrate.csv</code>.',
        },
    },
    {
        id: 'apple-health',
        label: 'Apple Health',
        metaDescription:
            'Export your Apple Health data from the iPhone — years of steps, sleep and heart rate — and chart it in your browser. Nothing leaves your device.',
        icon: 'apple-health',
        parserIds: ['apple-health'],
        request: 'Health app → your picture → Export All Health Data',
        format: 'export.xml, in a .zip',
        delay: 'A minute or two, on the phone',
        wait: 'instant',
        madeOnPhone: true,
        fills: ['steps', 'health'],
        link: { href: 'x-apple-health://', label: 'Open Health', iphoneApp: true },
        guide: {
            intro: 'The Health app exports everything your iPhone counted, including years of steps, how fast you walk and when you slept. With an Apple Watch, your heart rate and breathing too.',
            get: 'Export it from the Health app',
            steps: [
                'Open the <strong>Health</strong> app and tap your picture in the top right.',
                'Tap <strong>Export All Health Data</strong> and confirm.',
            ],
            wait: {
                title: 'Send it to your computer',
                body: 'Preparing the file takes a minute or two. Save <code>export.zip</code> to Files, or send it with AirDrop or email.',
            },
            dropNote:
                'Drop the <code>.zip</code> without unzipping it. It unpacks to several hundred megabytes, so reading takes a little while. Nights are read whichever app recorded them. Anything else other apps wrote into Health, like the steps from Garmin Connect, is read from their own exports instead.',
        },
    },
    {
        id: 'strava',
        label: 'Strava',
        metaDescription:
            'Download your Strava archive — every activity, .gpx and .fit alike — and map all your tracks at once in your browser. Nothing leaves your device.',
        icon: 'strava',
        parserIds: ['strava'],
        request: 'Download Request, from the account page',
        format: 'One track file per activity, in a .zip',
        delay: 'A few minutes',
        wait: 'minutes',
        fills: ['positions'],
        link: {
            href: 'https://www.strava.com/athlete/download_my_account',
            label: 'Open Strava',
        },
        guide: {
            intro: 'One request exports every activity on your account, each in its original format.',
            get: 'Request it from Strava',
            steps: [
                'Sign in if Strava asks. The page is also under <strong>Settings</strong> &rarr; <strong>My Account</strong>.',
                'Click <strong>Request Your Archive</strong>.',
            ],
            wait: {
                title: 'Wait for the email, usually a few minutes',
            },
            dropNote:
                'If your watch also syncs to Garmin Connect, both exports contain the same activities. You can drop both. Buho counts each activity once.',
        },
    },
    {
        id: 'apple-photos',
        label: 'Apple Photos',
        metaDescription:
            'Drop your Apple Photos library — no export to request — and chart every photo by day, person and score in your browser. Nothing leaves your device.',
        icon: 'flower',
        parserIds: ['apple-photos'],
        request: 'Nothing to request: the library itself, on your Mac',
        format: 'Photos Library.photoslibrary, in Pictures',
        delay: 'Immediate',
        wait: 'instant',
        fills: ['photos'],
        local: {
            name: 'Photos Library',
            where: 'From the Pictures folder on your Mac. The pictures stay in this tab, read one preview at a time.',
        },
        guide: {
            intro: 'Photos has no export of what it knows about your pictures. Buho reads the library itself: the dates, places and people Photos recorded, and the scores it gave each picture. Of the pictures, only the small previews Photos made are read, one at a time as they come on screen, and nothing leaves this tab.',
            get: 'Find the library on your Mac',
            steps: [
                'In the Finder, press <kbd>⇧⌘G</kbd>, type <code>~/Pictures</code> and press Enter. That opens your <strong>Pictures</strong> folder.',
                'Find <strong>Photos Library</strong>. The Finder shows it as a single file.',
            ],
            warning:
                'If Photos keeps your originals in iCloud, the database and the previews are still on the Mac. That is all Buho reads.',
            dropNote:
                'Drag <strong>Photos Library</strong> onto Buho. If it is refused, macOS is keeping the library closed: right-click it, choose <strong>Show Package Contents</strong>, open <strong>database</strong> and drop <code>Photos.sqlite</code> instead — everything but the pictures themselves.',
        },
    },
];

/** How this source is named in the UI, from its catalog id. */
export function sourceLabel(id: string): string {
    return CATALOG_SOURCES.find((source) => source.id === id)?.label ?? id;
}

/** A messaging service's name: its export's, or a word for an archive that names none. */
export const networkLabel = (network: string): string =>
    network === 'unknown' ? 'Unknown' : sourceLabel(network);

/** The modules a source feeds, in sidebar order. */
export function modulesFilledBy(source: CatalogSource): DataModule[] {
    return DATA_MODULES.filter((module) => source.fills.includes(module.id));
}

/**
 * The exports that can fill a module, soonest to arrive first.
 *
 * The dataset's side of the relationship, and the one an empty module needs:
 * standing in front of a dataset with nothing in it, the useful question is not
 * "what is this" but "what do I go and ask for". Ordering by wait means the
 * first name offered is the one that costs the least to try.
 */
export function sourcesFilling(module: ModuleId): CatalogSource[] {
    return CATALOG_SOURCES.filter((source) => source.fills.includes(module)).sort(
        (a, b) => EXPORT_WAIT_ORDER.indexOf(a.wait) - EXPORT_WAIT_ORDER.indexOf(b.wait)
    );
}
