<script lang="ts">
    import { resolve } from '$app/paths';
    import { resolvePage } from '#lib/paths.ts';
    import Shuffle from '@lucide/svelte/icons/shuffle';
    import { Guide } from '#lib/guide/guide.svelte.ts';
    import {
        getFaceCard,
        getFaceSummary,
        getOpened,
        getOverallLadder,
        getOverallSpread,
        getPhotoDays,
        getPhotoGuideSummary,
        getRandomPhotoUuid,
        getScoreSample,
        getScoresPresent,
        getStoredPhotoRow,
        getTopPhotoUuid,
        type StoredPhotoRow,
    } from '#lib/data/queries/photosGuideQueries.ts';
    import { moduleGroup } from '#lib/navigation.ts';
    import { photoPreviews } from '#lib/stores/photoPreviewsStore.svelte.ts';
    import { Reading } from '#lib/stores/reading.svelte.ts';
    import type { PhotoScoreId } from '#lib/types/photos.ts';
    import { formatMoment } from '#lib/utils/dates.ts';
    import { percent, plural } from '#lib/utils/format.ts';
    import { EXAMPLE_PHOTO, assetListing } from '#lib/visualizations/photosGuide.ts';

    import GuideFigure from '#lib/components/guide/GuideFigure.svelte';
    import GuideShell from '#lib/components/guide/GuideShell.svelte';
    import GuideStep from '#lib/components/guide/GuideStep.svelte';
    import GuideValue from '#lib/components/guide/GuideValue.svelte';
    import JsonListing from '#lib/components/guide/JsonListing.svelte';
    import FaceCardView from '#lib/components/photos/guide/FaceCard.svelte';
    import OpenedMosaic from '#lib/components/photos/guide/OpenedMosaic.svelte';
    import ScoreAxis from '#lib/components/photos/guide/ScoreAxis.svelte';
    import ScoreWall from '#lib/components/photos/guide/ScoreWall.svelte';
    import PhotoThumb from '#lib/components/photos/PhotoThumb.svelte';

    /**
     * What the Photos app writes down about every picture and never shows,
     * read from the library's database, in three parts: one picture's row,
     * then, across the whole library, view counts and faces, then the scores.
     *
     * "The Photos app" or "the app" is the app; "pictures" and "photos" are
     * the pictures. The text holds for any library and is rendered on the
     * server. A value read from the reader's own library, and only such a
     * value, goes inside the sentences through `GuideValue`; before a library
     * is read, a placeholder holds its place. The invented example is not a
     * value. It shows and counts, and reads nothing into it.
     */

    const STEPS = [
        { id: 'photos-row', title: 'One picture' },
        { id: 'photos-seen', title: 'Views and faces' },
        { id: 'photos-scores', title: 'Scores' },
    ];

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

    const guide = new Guide({
        module: 'photos',
        source: 'apple-photos',
        rows: 'pictures',
        subject: 'library',
        read: (range) => {
            const wallScores = getScoresPresent(WALL_SCORES, range);
            return {
                summary: getPhotoGuideSummary(range),
                history: getPhotoDays(),
                opened: getOpened(30, range),
                faceSummary: getFaceSummary(range),
                face: getFaceCard('top', range),
                spread: getOverallSpread(40, range),
                ladder: getOverallLadder(12, range),
                topUuid: getTopPhotoUuid(range),
                wallScores,
                sample: wallScores.then((scores) => getScoreSample(scores, 100, range)),
            };
        },
        holds: ({ summary }) => summary.photos + summary.videos > 0,
    });
    const { blank, ready, period } = $derived(guide);
    const summary = $derived(guide.figures?.summary);
    const opened = $derived(guide.figures?.opened);
    const faceSummary = $derived(guide.figures?.faceSummary);
    const spread = $derived(guide.figures?.spread);
    const ladder = $derived(guide.figures?.ladder ?? []);
    const wallScores = $derived(guide.figures?.wallScores ?? []);
    const sample = $derived(guide.figures?.sample ?? []);

    /** The pictures the figures are read from, in a sentence. */
    const picturesRead = $derived(period.range ? period.label : 'your library');
    /** Why a figure is empty: the library has none of it, or the window does not. */
    const missing = (why: string) => (period.range ? 'None in the period picked above.' : why);

    /* --- one picture ------------------------------------------------------- */

    /** The picture with the highest score, until another is asked for. */
    let rowUuid = $derived(guide.figures?.topUuid ?? null);
    const rowIsTop = $derived(rowUuid === (guide.figures?.topUuid ?? null));
    const row = new Reading<StoredPhotoRow | null>({
        empty: null,
        wanted: () => (ready ? rowUuid : null),
        read: () => getStoredPhotoRow(rowUuid!),
    });
    const storedRow = $derived(row.value);
    const rowLines = $derived(assetListing(storedRow ?? EXAMPLE_PHOTO));

    async function anotherPicture() {
        rowUuid = (await getRandomPhotoUuid(period.range)) ?? rowUuid;
    }

    function topPicture() {
        rowUuid = guide.figures?.topUuid ?? null;
    }

    /* --- faces ------------------------------------------------------------- */

    /** One of the clearest faces, until another is asked for. */
    let face = $derived(guide.figures?.face ?? null);
    let faceBusy = $state(false);
    async function anotherFace() {
        faceBusy = true;
        try {
            face = (await getFaceCard('random', period.range)) ?? face;
        } finally {
            faceBusy = false;
        }
    }

    const formatScore = (value: number) =>
        value.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
</script>

<GuideShell
    {guide}
    steps={STEPS}
    unit={{ one: 'picture', many: 'pictures' }}
    sample="an invented library"
    invitation="Let's open that database and see what's in it."
>
    {#snippet lede()}
        The Photos app keeps a database inside your library. For each picture it has when and where
        it was taken, and things the app never shows: a score for how good the picture looks, how
        many times it was viewed, the faces in it and a guess at each person's age.
    {/snippet}
    {#snippet detail()}
        <GuideValue value={() => summary!.photos.toLocaleString()} />
        {plural(summary?.photos, 'photo')} and <GuideValue
            value={() => summary!.videos.toLocaleString()}
        />
        {plural(summary?.videos, 'video')}
    {/snippet}

    <GuideStep id="photos-row">
        <div class="guide-prose">
            <p>
                Your library looks like one file in the Finder, but it is a folder: the pictures at
                full size, small copies of them, and the database, a single file called
                <code>Photos.sqlite</code>. Each picture has a row in a table called
                <code>ZASSET</code>, and more rows about it in other tables. Apple named every table
                and column with a Z at the start, and has never documented them.
            </p>
            <p>
                {#if storedRow && rowIsTop}
                    Below is the picture with the highest overall score in {picturesRead}, and the
                    values the database has for it.
                {:else if storedRow}
                    Below is a picture from your library, and the values the database has for it.
                {:else}
                    Below is an invented picture, and the values the database would have for it.
                {/if}
            </p>
        </div>

        <div class="row-card">
            <div class="row-head">
                <div class="frame">
                    {#if storedRow}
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
                    {#if storedRow}
                        <time
                            class="guide-value moment"
                            datetime={storedRow.timestamp.replace(' ', 'T')}
                        >
                            {formatMoment(storedRow.timestamp)}
                        </time>
                        <span>
                            {rowIsTop
                                ? `The highest overall score in ${picturesRead}`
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
                label={storedRow ? 'This picture, as the database stores it' : 'An example picture'}
            />
        </div>

        <div class="guide-prose">
            <p>
                Values marked Shown appear in the Photos app: the date, the place, the heart of a
                favourite. Values marked Hidden appear nowhere in the app, and the rest of this
                guide is about them. This guide reads the database, and the small copies when it
                shows a picture, never the pictures at full size.
            </p>
            {#if ready && !photoPreviews.available}
                <p>
                    Only the database was dropped here, so no picture can be shown. Drop the whole
                    library to see them.
                </p>
            {/if}
        </div>
    </GuideStep>

    <GuideStep id="photos-seen">
        <div class="guide-prose">
            <p>
                Some of the hidden values are counts. The app counts how many times each picture was
                viewed, in a column called
                <code>ZVIEWCOUNT</code>, and shows the count nowhere{#if blank || (ready && opened && opened.counted > 0 && opened.top.length > 0)}:
                    <GuideValue value={() => percent(opened!.never / opened!.counted)} /> of your pictures
                    have a count of 0, and the highest is
                    <GuideValue value={() => opened!.top[0].views.toLocaleString()} />{/if}.
            </p>
        </div>

        <GuideFigure
            caption="The 30 pictures with the highest view counts. Click one to see it larger."
            ready={(opened?.top.length ?? 0) > 0}
            empty={missing('This library keeps no view counts.')}
            placeholderHeight={420}
            bare
        >
            <OpenedMosaic photos={opened?.top ?? []} />
        </GuideFigure>

        <div class="guide-prose">
            <p>
                The app also looks for faces in every picture. Each face it finds has a row in a
                table called <code>ZDETECTEDFACE</code>, with its position in the picture, and the
                faces that look alike are grouped as one person, named or not{#if blank || (ready && faceSummary)}:
                    <GuideValue value={() => faceSummary!.faces.toLocaleString()} />
                    {plural(faceSummary?.faces, 'face')} in
                    <GuideValue value={() => faceSummary!.pictures.toLocaleString()} />
                    {plural(faceSummary?.pictures, 'picture')} here, grouped into
                    <GuideValue value={() => faceSummary!.people.toLocaleString()} />
                    {plural(faceSummary?.people, 'person', 'people')},
                    <GuideValue value={() => faceSummary!.named.toLocaleString()} /> of them with a name{/if}.
            </p>
            <p>
                For most faces, the app also stores guesses about the person: an age group, a
                gender, a smile, glasses, a beard, a skin tone. None of these guesses appears in the
                app. Here is one face and its row.
            </p>
        </div>

        <GuideFigure
            caption="The face is cut out of the picture it was found in. Codes the app gave are on the left of each line; the words, where known, are on the right."
            ready={face !== null}
            empty={missing('The app found no faces in this library.')}
            placeholderHeight={320}
        >
            {#if face}
                <FaceCardView {face} onAnother={anotherFace} busy={faceBusy} />
            {/if}
        </GuideFigure>

        {#if ready && facesPage}
            <div class="guide-links">
                <a class="guide-link" href={resolvePage(facesPage.href)}>
                    Go through one person's faces, and the guesses about each, on the Faces page
                </a>
            </div>
        {/if}
    </GuideStep>

    <GuideStep id="photos-scores">
        <div class="guide-prose">
            <p>
                Every picture has an overall score from 0 to 1, stored as
                <code>
                    ZOVERALLAESTHETICSCORE
                </code>{#if blank || (ready && spread && spread.scored > 0 && spread.median !== null)}:
                    <GuideValue value={() => spread!.scored.toLocaleString()} />
                    {plural(spread?.scored, 'picture has', 'pictures have')} one here, half of them below
                    <GuideValue value={() => formatScore(spread!.median!)} />{/if}. It is how good
                the picture looks, as the app judges it, and the app never shows it.
            </p>
        </div>

        <GuideFigure
            caption="Top: how many pictures got each score. Bottom: pictures at even steps from the lowest score to the highest. Point at a picture to mark its score on the chart, click it to see it larger."
            ready={spread !== undefined && spread.scored > 0}
            empty={missing('No picture in this library has this score.')}
            placeholderHeight={330}
        >
            {#if spread}
                <ScoreAxis {spread} {ladder} />
            {/if}
        </GuideFigure>

        <div class="guide-prose">
            <p>
                The overall score is not the only one. About twenty others are in a table called
                <code>ZCOMPUTEDASSETATTRIBUTES</code>, each for one quality: composition, lighting,
                a sharp subject, a well-timed shot, and one for failure… Most go from −1 to 1. Pick
                one to sort up to a hundred of your photos by it.
            </p>
        </div>

        <GuideFigure
            caption="Up to a hundred of your photos across the years, sorted by the score picked, highest first, left to right, then down. The coloured strip under each photo is its year; photos without that score come last, faded. Click a photo to see all its scores."
            ready={sample.length > 0 && wallScores.length > 0}
            empty={missing('This library has none of these scores.')}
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
</GuideShell>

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

    .row-info .moment {
        font-size: var(--text-body);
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
