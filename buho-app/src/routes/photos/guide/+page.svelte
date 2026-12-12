<script lang="ts">
    import { resolve } from '$app/paths';
    import Shuffle from '@lucide/svelte/icons/shuffle';
    import { dataStore } from '#lib/stores/dataStore.svelte.ts';
    import { photoPreviews } from '#lib/stores/photoPreviewsStore.svelte.ts';
    import { moduleById } from '#lib/data/modules.ts';
    import { moduleGroup } from '#lib/navigation.ts';
    import { SITE_URL } from '#lib/seo.ts';
    import { storedPhotos } from '#lib/photos/scores.ts';
    import type { PhotoScoreId } from '#lib/types/photos.ts';

    import Seo from '#lib/components/Seo.svelte';
    import GuideArticle from '#lib/components/guide/GuideArticle.svelte';
    import GuideHero from '#lib/components/guide/GuideHero.svelte';
    import GuideStep from '#lib/components/guide/GuideStep.svelte';
    import GuideFigure from '#lib/components/guide/GuideFigure.svelte';
    import GuideNote from '#lib/components/guide/GuideNote.svelte';
    import GuideStart from '#lib/components/guide/GuideStart.svelte';
    import JsonListing from '#lib/components/guide/JsonListing.svelte';
    import PhotoThumb from '#lib/components/photos/PhotoThumb.svelte';
    import OpenedMosaic from '#lib/components/photos/guide/OpenedMosaic.svelte';
    import BurstSkyline from '#lib/components/photos/guide/BurstSkyline.svelte';
    import FaceCardView from '#lib/components/photos/guide/FaceCard.svelte';
    import GuessCensus from '#lib/components/photos/guide/GuessCensus.svelte';
    import ScoreAxis from '#lib/components/photos/guide/ScoreAxis.svelte';
    import ScoreWall from '#lib/components/photos/guide/ScoreWall.svelte';

    import {
        getBursts,
        getFaceCard,
        getFaceSummary,
        getGuessCensus,
        getOpened,
        getOverallLadder,
        getOverallSpread,
        getPhotoGuideSummary,
        getRandomPhotoUuid,
        getScoreSample,
        getScoresPresent,
        getStoredPhotoRow,
        getTopPhotoUuid,
        type BurstShot,
        type FaceCard,
        type FaceSummary,
        type GuessCount,
        type LadderPhoto,
        type OpenedCounts,
        type PhotoGuideSummary,
        type ScoreSpread,
        type ScoredPhoto,
        type StoredPhotoRow,
    } from '#lib/data/queries/photosGuideQueries.ts';
    import {
        EXAMPLE_PHOTO,
        LIBRARY_LINES,
        assetListing,
        censusRows,
        percent,
    } from '#lib/visualizations/photosGuide.ts';

    /**
     * What the Photos app writes down about every picture and never shows,
     * read from the library's database: first the file and one picture's row,
     * then, across the whole library, view counts, burst frames, faces and
     * the guesses about them, and the scores.
     *
     * Every paragraph opens on what it is about and closes on what to take
     * from it, so the page can be skimmed. "The Photos app" or "the app" is
     * the app; "pictures" and "photos" are the pictures. The text holds for
     * any library and is rendered on the server; the reader's own figures sit
     * apart, in the notes. It shows and counts, and reads nothing into it.
     */

    const photosModule = moduleById('photos');

    const STEPS = [
        { id: 'photos-library', title: 'A database inside your library', part: 'The database' },
        { id: 'photos-row', title: 'One picture in the database' },
        {
            id: 'photos-views',
            title: 'How many times each picture was viewed',
            part: 'Not shown in the app',
        },
        { id: 'photos-bursts', title: 'The other frames of a burst' },
        { id: 'photos-faces', title: 'The faces the app finds' },
        { id: 'photos-score', title: 'A score for every picture' },
        { id: 'photos-scores', title: 'About twenty more scores' },
    ].map((step, index) => ({ ...step, number: index + 1 }));

    const step = (id: string) => STEPS.find((candidate) => candidate.id === id)!;

    const TITLE = 'What Apple Photos knows about your pictures';
    const DESCRIPTION =
        'What the Apple Photos app stores about your pictures and never shows: a score for every picture, view counts, the faces it finds and its guesses about each person. Read from the Photos.sqlite database in your library.';

    const articleLd = {
        '@context': 'https://schema.org',
        '@type': 'TechArticle',
        headline: TITLE,
        description: DESCRIPTION,
        url: `${SITE_URL}/photos/guide`,
        about: { '@type': 'Thing', name: 'Apple Photos library database (Photos.sqlite)' },
        isPartOf: { '@type': 'WebSite', name: 'Buho', url: SITE_URL },
    };

    /** The scores the last step sorts by, in the order offered. */
    const WALL_SCORES: PhotoScoreId[] = [
        'pleasant_composition',
        'pleasant_lighting',
        'sharply_focused_subject',
        'well_timed_shot',
        'interesting_subject',
        'failure',
        'curation',
        'overall',
    ];

    /** The page that goes through one person's faces, once the module has one. */
    const facesPage = moduleGroup('photos').pages.find((page) => page.label === 'Faces');

    /* --- the library, once there is one ----------------------------------- */

    const hasData = $derived(dataStore.loaded.photos && !dataStore.isLoading);
    const stored = $derived(storedPhotos(dataStore.inventory));
    const previews = $derived(photoPreviews.available);

    let loaded = $state(false);
    let summary = $state<PhotoGuideSummary | null>(null);
    let opened = $state.raw<OpenedCounts | null>(null);
    let bursts = $state.raw<BurstShot[]>([]);
    let faceSummary = $state<FaceSummary | null>(null);
    let census = $state.raw<GuessCount[]>([]);
    let face = $state.raw<FaceCard | null>(null);
    let spread = $state.raw<ScoreSpread | null>(null);
    let ladder = $state.raw<LadderPhoto[]>([]);
    let wallScores = $state.raw<PhotoScoreId[]>([]);
    let sample = $state.raw<ScoredPhoto[]>([]);
    let topUuid = $state<string | null>(null);

    // One pass over the tables the import has finished building, read again
    // when the number of stored pictures changes: another library, or one gone.
    let readFor = -1;
    $effect(() => {
        const rows = stored;
        if (!hasData) {
            readFor = -1;
            loaded = false;
            return;
        }
        if (readFor === rows) return;
        readFor = rows;
        void (async () => {
            const present = await getScoresPresent(WALL_SCORES);
            const [s, o, b, fs, c, f, sp, l, w, t] = await Promise.all([
                getPhotoGuideSummary(),
                getOpened(30),
                getBursts(),
                getFaceSummary(),
                getGuessCensus(),
                getFaceCard('top'),
                getOverallSpread(40),
                getOverallLadder(12),
                getScoreSample(present, 100),
                getTopPhotoUuid(),
            ]);
            if (readFor !== rows) return;
            [summary, opened, bursts, faceSummary, census, face] = [s, o, b, fs, c, f];
            [spread, ladder, sample, topUuid] = [sp, l, w, t];
            wallScores = present;
            rowUuid = t;
            rowIsTop = true;
            loaded = true;
        })();
    });

    const ready = $derived(hasData && loaded);
    const placeholder = $derived(
        hasData
            ? 'Reading your library…'
            : 'Drawn from your library, in this tab, once it is loaded.'
    );

    /* --- one picture ------------------------------------------------------- */

    let rowUuid = $state<string | null>(null);
    /** Whether the row shows the picture with the highest score, as it does at first. */
    let rowIsTop = $state(true);
    let storedRow = $state<StoredPhotoRow | null>(null);
    let rowFor: string | null = null;
    $effect(() => {
        const uuid = ready ? rowUuid : null;
        if (!uuid) {
            rowFor = null;
            storedRow = null;
            return;
        }
        if (uuid === rowFor) return;
        rowFor = uuid;
        void getStoredPhotoRow(uuid).then((row) => {
            if (rowFor === uuid) storedRow = row;
        });
    });

    const ownRow = $derived(ready && storedRow !== null);
    const rowLines = $derived(assetListing(ownRow && storedRow ? storedRow : EXAMPLE_PHOTO));

    async function anotherPicture() {
        const uuid = await getRandomPhotoUuid();
        if (uuid) {
            rowUuid = uuid;
            rowIsTop = uuid === topUuid;
        }
    }

    function topPicture() {
        rowUuid = topUuid;
        rowIsTop = true;
    }

    /* --- faces ------------------------------------------------------------- */

    let faceBusy = $state(false);
    async function anotherFace() {
        faceBusy = true;
        try {
            const next = await getFaceCard('random');
            if (next) face = next;
        } finally {
            faceBusy = false;
        }
    }

    const censusList = $derived(censusRows(census));

    /* --- wording ----------------------------------------------------------- */

    function formatDay(date: string): string {
        const parsed = new Date(`${date}T00:00:00Z`);
        if (Number.isNaN(parsed.getTime())) return date;
        return parsed.toLocaleDateString(undefined, {
            day: 'numeric',
            month: 'long',
            year: 'numeric',
            timeZone: 'UTC',
        });
    }

    /** A stored time, worded: "14 July 2023, 18:42", on the clock where it was taken. */
    function formatMoment(stamp: string): string {
        const parsed = new Date(`${stamp.replace(' ', 'T')}Z`);
        if (Number.isNaN(parsed.getTime())) return stamp;
        return parsed.toLocaleString(undefined, {
            day: 'numeric',
            month: 'long',
            year: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
            timeZone: 'UTC',
        });
    }

    const plural = (n: number, one: string, many: string) =>
        `${n.toLocaleString()} ${n === 1 ? one : many}`;

    const formatScore = (value: number) =>
        value.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

    const framesTaken = $derived(bursts.reduce((sum, burst) => sum + burst.frames, 0));
    const longestBurst = $derived(bursts.reduce((most, burst) => Math.max(most, burst.frames), 0));
</script>

<Seo
    title="What Apple Photos knows about your pictures — Buho"
    description={DESCRIPTION}
    jsonLd={articleLd}
/>

<GuideArticle contents={STEPS}>
    <GuideHero kicker="Photos guide" title={TITLE}>
        {#snippet lede()}
            <p>
                You know your pictures through the Photos app. It sorts them by day, by place and by
                the people in them.
            </p>
            <p>
                The app keeps a database inside your library. For each picture, it writes down when
                and where it was taken. It also writes down things it never shows you: a score for
                how good the picture looks, how many times it was viewed, the faces in it and a
                guess at each person's age.
            </p>
            <p>
                This guide reads that database and shows you what is in it. Nothing leaves this
                browser tab.
            </p>
        {/snippet}

        {#if hasData}
            <GuideNote label="In your library">
                {#if summary && ready}
                    <strong>{plural(summary.photos, 'photo', 'photos')}</strong> and
                    <strong>
                        {plural(summary.videos, 'video', 'videos')}
                    </strong>{#if summary.firstDate && summary.lastDate}, from
                        <strong>{formatDay(summary.firstDate)}</strong> to
                        <strong>{formatDay(summary.lastDate)}</strong>{/if}.
                {:else}
                    Reading your library…
                {/if}
            </GuideNote>
        {:else}
            <GuideStart module={photosModule} />
        {/if}
    </GuideHero>

    <GuideStep {...step('photos-library')} kicker="Photos Library.photoslibrary">
        <div class="guide-prose">
            <p>
                Your library looks like one file in the Finder, but it is a folder. It contains your
                pictures at full size, small copies of them, and the database. The database is a
                single file called <code>Photos.sqlite</code>.
            </p>
        </div>

        <JsonListing lines={LIBRARY_LINES} label="What is in the library folder" />

        <div class="guide-prose">
            <p>
                This guide reads the database, and the small copies when it shows you a picture. It
                never opens your pictures at full size.
            </p>
        </div>

        {#if ready && summary}
            <GuideNote label="In your library">
                The database lists <strong>
                    {plural(
                        summary.photos + summary.videos,
                        'picture or video',
                        'pictures and videos'
                    )}
                </strong>{#if faceSummary}
                    and <strong>{plural(faceSummary.faces, 'face', 'faces')}</strong>{/if}.
                {#if previews}
                    The small copies are there too, so pictures appear below.
                {:else}
                    Only the database was dropped, so no picture can be shown. Drop the whole
                    library to see them.
                {/if}
            </GuideNote>
        {/if}
    </GuideStep>

    <GuideStep {...step('photos-row')} kicker="ZASSET">
        <div class="guide-prose">
            <p>
                The database has one row for each picture, in a table called <code>ZASSET</code>.
                Other tables add more rows about the same picture. Apple named every table and
                column with a Z at the start, and has never documented them.
            </p>
            <p>
                {#if ownRow && rowIsTop}
                    Below is the picture in your library with the highest overall score, and the
                    values the database holds for it.
                {:else if ownRow}
                    Below is a picture from your library, and the values the database holds for it.
                {:else}
                    Below is an invented picture, and the values the database would hold for it.
                {/if}
            </p>
        </div>

        <div class="row-card">
            <div class="row-head">
                <div class="frame">
                    {#if ownRow && storedRow}
                        <PhotoThumb
                            uuid={storedRow.uuid}
                            size="large"
                            fit="contain"
                            label="No preview"
                        />
                    {:else}
                        <span class="invented">An invented picture</span>
                    {/if}
                </div>
                <div class="row-info">
                    {#if ownRow && storedRow}
                        <strong>{formatMoment(storedRow.timestamp)}</strong>
                        <span>
                            {rowIsTop
                                ? 'The highest overall score in your library'
                                : 'A picture picked at random'}
                        </span>
                    {:else}
                        <strong>14 July 2023, 18:42</strong>
                        <span>Invented, with values of the kind a real picture has</span>
                    {/if}
                    {#if ready}
                        <div class="row-buttons">
                            <button type="button" onclick={anotherPicture}>
                                <Shuffle size={14} strokeWidth={1.75} aria-hidden="true" />
                                Another picture
                            </button>
                            {#if !rowIsTop}
                                <button type="button" onclick={topPicture}>Highest score</button>
                            {/if}
                        </div>
                    {/if}
                </div>
            </div>
            <JsonListing
                lines={rowLines}
                syntax="sqlite"
                label={ownRow ? 'This picture, as the database stores it' : 'An example picture'}
            />
        </div>

        <div class="guide-prose">
            <p>
                Values marked Shown appear in the Photos app: the date, the place, the heart of a
                favourite. Values marked Hidden appear nowhere in the app. The rest of this guide
                looks at the hidden values across your whole library.
            </p>
        </div>
    </GuideStep>

    <GuideStep {...step('photos-views')} kicker="ZVIEWCOUNT">
        <div class="guide-prose">
            <p>
                The app keeps a view count for every picture, in a column called
                <code>ZVIEWCOUNT</code>. You cannot see this count anywhere in the app. Below are
                the pictures with the highest counts, each drawn as large as its count.
            </p>
        </div>

        <GuideFigure
            caption="The 30 pictures with the highest view counts. Click one to see it larger."
            ready={ready && (opened?.top.length ?? 0) > 0}
            placeholder={ready ? 'This library keeps no view counts.' : placeholder}
            placeholderHeight={420}
            bare
        >
            <OpenedMosaic photos={opened?.top ?? []} />
        </GuideFigure>

        {#if ready && opened && opened.counted > 0 && opened.top.length > 0}
            <GuideNote label="In your library">
                <strong>{percent(opened.never / opened.counted)}</strong> of your pictures have a
                view count of 0. The highest count is
                <strong>{opened.top[0].views.toLocaleString()}</strong>.
            </GuideNote>
        {/if}
    </GuideStep>

    <GuideStep {...step('photos-bursts')} kicker="ZAVALANCHEUUID">
        <div class="guide-prose">
            <p>
                A burst is a series of pictures taken within a second or two. The library shows only
                one of them. The other frames are still in the database, tied to the one shown by a
                shared value in the column <code>ZAVALANCHEUUID</code>.
            </p>
        </div>

        <GuideFigure
            caption="One column per burst, in the order they were taken. The dark square at the bottom is the frame the library shows; above it are the other frames of the burst."
            ready={ready && bursts.length > 0}
            placeholder={ready ? 'There are no bursts in this library.' : placeholder}
            placeholderHeight={240}
        >
            <BurstSkyline {bursts} />
        </GuideFigure>

        {#if ready && bursts.length > 0}
            <div class="guide-tiles" aria-label="Bursts in your library">
                <div class="guide-tile">
                    <span class="guide-tile-value">{bursts.length.toLocaleString()}</span>
                    <span class="guide-tile-label">bursts</span>
                </div>
                <div class="guide-tile">
                    <span class="guide-tile-value">{framesTaken.toLocaleString()}</span>
                    <span class="guide-tile-label">frames taken</span>
                </div>
                <div class="guide-tile">
                    <span class="guide-tile-value">
                        {(framesTaken - bursts.length).toLocaleString()}
                    </span>
                    <span class="guide-tile-label">frames not shown in the library</span>
                </div>
                <div class="guide-tile">
                    <span class="guide-tile-value">{longestBurst.toLocaleString()}</span>
                    <span class="guide-tile-label">frames in the longest burst</span>
                </div>
            </div>
        {/if}
    </GuideStep>

    <GuideStep {...step('photos-faces')} kicker="ZDETECTEDFACE">
        <div class="guide-prose">
            <p>
                The app looks for faces in every picture. Each face it finds gets a row in a table
                called <code>ZDETECTEDFACE</code>, with its position in the picture. The app then
                groups faces that look alike as one person, even if you never named that person.
            </p>
        </div>

        {#if ready && faceSummary}
            <GuideNote label="In your library">
                The app found <strong>{plural(faceSummary.faces, 'face', 'faces')}</strong> in
                <strong>{plural(faceSummary.pictures, 'picture', 'pictures')}</strong>. It grouped
                them into <strong>{plural(faceSummary.people, 'person', 'people')}</strong>, of whom
                <strong>{faceSummary.seenOnce.toLocaleString()}</strong>
                appear in only one picture. <strong>{faceSummary.named.toLocaleString()}</strong> of them
                have a name.
            </GuideNote>
        {/if}

        <div class="guide-prose">
            <p>
                For most faces, the app also stores guesses about the person: an age group, a
                gender, a smile, glasses, a beard, a skin tone. None of these guesses appears in the
                app. Here is one face and its row.
            </p>
        </div>

        <GuideFigure
            caption="The face is cut out of the picture it was found in. Codes the app gave are on the left of each line; the words, where known, are on the right."
            ready={ready && face !== null}
            placeholder={ready ? 'The app found no faces in this library.' : placeholder}
            placeholderHeight={320}
        >
            {#if face}
                <FaceCardView {face} onAnother={anotherFace} busy={faceBusy} />
            {/if}
        </GuideFigure>

        <div class="guide-prose">
            <p>
                Apple does not say what the codes mean. The words next to some of them come from
                people who studied the database; the other codes stay numbers. These are the app's
                guesses, made face by face, and the same person can get different guesses from one
                picture to the next.
            </p>
            <p>
                The chart below counts the guesses across every face in your library. Each bar is
                one kind of guess, split by the codes the app gave.
            </p>
        </div>

        <GuideFigure
            caption="Every guess the app made about the faces in your library, counted by code."
            ready={ready && censusList.length > 0}
            placeholder={ready
                ? 'The app made no guesses about faces in this library.'
                : placeholder}
            placeholderHeight={360}
        >
            <GuessCensus rows={censusList} />
        </GuideFigure>

        {#if ready && facesPage}
            <div class="guide-links">
                <a class="guide-link" href={resolve(facesPage.href)}>
                    Go through one person's faces, and the guesses about each, on the Faces page
                </a>
            </div>
        {/if}
    </GuideStep>

    <GuideStep {...step('photos-score')} kicker="ZOVERALLAESTHETICSCORE">
        <div class="guide-prose">
            <p>
                The app gives every picture an overall score from 0 to 1, stored as
                <code>ZOVERALLAESTHETICSCORE</code>. The name means "overall aesthetic score": how
                good the picture looks, as the app judges it. Apple does not say how the score is
                computed, and the app never shows it.
            </p>
        </div>

        <GuideFigure
            caption="Top: how many pictures got each score. Bottom: pictures taken at even steps from the lowest score to the highest. Click one to see it larger."
            ready={ready && spread !== null && spread.scored > 0}
            placeholder={ready ? 'No picture in this library has this score.' : placeholder}
            placeholderHeight={330}
        >
            {#if spread}
                <ScoreAxis {spread} {ladder} />
            {/if}
        </GuideFigure>

        {#if ready && spread && spread.scored > 0 && spread.median !== null}
            <GuideNote label="In your library">
                <strong>{plural(spread.scored, 'picture has', 'pictures have')}</strong> this score.
                Half of them score below <strong>{formatScore(spread.median)}</strong>.
            </GuideNote>
        {/if}
    </GuideStep>

    <GuideStep {...step('photos-scores')} kicker="ZCOMPUTEDASSETATTRIBUTES">
        <div class="guide-prose">
            <p>
                The app stores about twenty other scores for each picture, in a table called
                <code>ZCOMPUTEDASSETATTRIBUTES</code>. Each has a name, such as composition,
                lighting, sharp subject, well-timed shot or failure. Most of them go from −1 to 1.
            </p>
            <p>
                Below are up to a hundred of your photos, taken across the years. Pick a score to
                sort them by it, highest first. Click a photo to see all its scores.
            </p>
        </div>

        <GuideFigure
            caption="Sorted left to right, then down. The coloured strip under each photo is its year. Photos without the chosen score come last, faded."
            ready={ready && sample.length > 0 && wallScores.length > 0}
            placeholder={ready ? 'This library has none of these scores.' : placeholder}
            placeholderHeight={560}
            bare
        >
            <ScoreWall {sample} scores={wallScores} />
        </GuideFigure>

        <div class="guide-links">
            <a class="guide-cta" href={resolve('/photos/explore')}>Open the Explorer</a>
            <a class="guide-link" href={resolve('/photos/scores')}>Compare two scores</a>
        </div>
    </GuideStep>
</GuideArticle>

<style>
    .row-card {
        display: flex;
        flex-direction: column;
        gap: 0.75rem;
    }

    .row-head {
        display: flex;
        align-items: center;
        gap: 1rem;
    }

    .frame {
        flex: none;
        width: 9rem;
        height: 9rem;
        border-radius: var(--radius-lg);
        overflow: hidden;
    }

    .row-info {
        display: flex;
        flex-direction: column;
        align-items: flex-start;
        gap: 0.35rem;
        font-size: var(--text-small);
        color: hsl(var(--muted-foreground));
    }

    .row-info strong {
        font-size: var(--text-body);
        color: hsl(var(--foreground));
    }

    .invented {
        display: flex;
        align-items: center;
        justify-content: center;
        height: 100%;
        border: 1px dashed hsl(var(--border-strong));
        border-radius: var(--radius-lg);
        background: var(--module-soft);
        font-size: var(--text-small);
        color: var(--module-accent);
    }

    .row-buttons {
        display: flex;
        margin-top: 0.25rem;
        flex-wrap: wrap;
        gap: 0.4rem;
    }

    .row-buttons button {
        display: inline-flex;
        align-items: center;
        gap: 0.35rem;
        padding: 0.3rem 0.75rem;
        border: 1px solid hsl(var(--border-strong));
        border-radius: var(--radius-pill);
        background: hsl(var(--background));
        font-size: var(--text-small);
        color: hsl(var(--foreground));
        cursor: pointer;
    }

    .row-buttons button:hover {
        border-color: var(--module-accent);
    }
</style>
