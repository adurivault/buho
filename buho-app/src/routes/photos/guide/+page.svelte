<script lang="ts">
    import { resolve } from '$app/paths';
    import { dataStore } from '#lib/stores/dataStore.svelte.ts';
    import { photoPreviews } from '#lib/stores/photoPreviewsStore.svelte.ts';
    import { moduleById } from '#lib/data/modules.ts';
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
    import DayLine from '#lib/components/guide/DayLine.svelte';
    import DayPicker from '#lib/components/guide/DayPicker.svelte';
    import DaySheet from '#lib/components/photos/guide/DaySheet.svelte';
    import YearRings from '#lib/components/photos/guide/YearRings.svelte';
    import OriginStream from '#lib/components/photos/guide/OriginStream.svelte';
    import CameraLanes from '#lib/components/photos/guide/CameraLanes.svelte';
    import BurstSkyline from '#lib/components/photos/guide/BurstSkyline.svelte';
    import OpenedMosaic from '#lib/components/photos/guide/OpenedMosaic.svelte';
    import ScoreWall from '#lib/components/photos/guide/ScoreWall.svelte';

    import {
        getBursts,
        getCamerasByMonth,
        getDayPhotos,
        getOpened,
        getOriginsByMonth,
        getPhotoDays,
        getPhotoGuideSummary,
        getScoreSample,
        getScoresPresent,
        getStoredPhotoRow,
        type BurstShot,
        type CameraMonth,
        type DayPhoto,
        type OpenedCounts,
        type OriginMonth,
        type PhotoDay,
        type PhotoGuideSummary,
        type ScoredPhoto,
        type StoredPhotoRow,
    } from '#lib/data/queries/photosGuideQueries.ts';
    import type { RecordLine } from '#lib/visualizations/jsonListing.ts';
    import {
        EXAMPLE_PHOTO,
        LIBRARY_LINES,
        assetListing,
        cameraLanes,
        originSeries,
        percent,
        photoMarks,
        pickPhotoDay,
    } from '#lib/visualizations/photosGuide.ts';

    /**
     * What an Apple Photos library holds, read the way it is built: the
     * package, one photo's row, one day of pictures, then what the whole
     * library adds up to, ending on the scores Photos gives every picture.
     *
     * Every sentence holds for any library and is rendered on the server for
     * whoever arrives from a search; the reader's own figures sit apart, in
     * the notes. It shows and counts, and draws no conclusion about the person.
     *
     * The faces and what Photos guesses about them have a page of their own.
     */

    const photosModule = moduleById('photos');

    const STEPS = [
        { id: 'photos-library', title: 'The library', part: 'The library' },
        { id: 'photos-row', title: 'One photo, one row' },
        { id: 'photos-day', title: 'One day, rebuilt', part: 'Zoom in' },
        { id: 'photos-years', title: 'Every day, year by year', part: 'Zoom out' },
        { id: 'photos-apps', title: 'The apps that added them' },
        { id: 'photos-cameras', title: 'The cameras that took them' },
        { id: 'photos-bursts', title: 'The frames Photos keeps out of sight' },
        { id: 'photos-opened', title: 'The ones you open' },
        { id: 'photos-scores', title: 'How Photos ranks them' },
    ].map((step, index) => ({ ...step, number: index + 1 }));

    const step = (id: string) => STEPS.find((candidate) => candidate.id === id)!;

    const TITLE = 'Inside an Apple Photos library';
    const DESCRIPTION =
        'What an Apple Photos library holds: Photos.sqlite and its ZASSET table, dates counted from 2001, the apps and cameras behind each picture, hidden burst frames, view counts and the scores Photos computes.';

    const articleLd = {
        '@context': 'https://schema.org',
        '@type': 'TechArticle',
        headline: TITLE,
        description: DESCRIPTION,
        url: `${SITE_URL}/photos/guide`,
        about: { '@type': 'Thing', name: 'Apple Photos library (Photos.sqlite)' },
        isPartOf: { '@type': 'WebSite', name: 'Buho', url: SITE_URL },
    };

    /** The scores the last step ranks by, in the order offered. */
    const WALL_SCORES: PhotoScoreId[] = [
        'overall',
        'curation',
        'pleasant_composition',
        'pleasant_lighting',
        'sharply_focused_subject',
        'well_timed_shot',
        'failure',
    ];

    /* --- the library, once there is one ----------------------------------- */

    const hasData = $derived(dataStore.loaded.photos && !dataStore.isLoading);
    const stored = $derived(storedPhotos(dataStore.inventory));
    const previews = $derived(photoPreviews.available);

    let loaded = $state(false);
    let summary = $state<PhotoGuideSummary | null>(null);
    let days = $state.raw<PhotoDay[]>([]);
    let origins = $state.raw<OriginMonth[]>([]);
    let cameras = $state.raw<CameraMonth[]>([]);
    let bursts = $state.raw<BurstShot[]>([]);
    let opened = $state.raw<OpenedCounts | null>(null);
    let wallScores = $state.raw<PhotoScoreId[]>([]);
    let sample = $state.raw<ScoredPhoto[]>([]);

    // One pass over a table the import has finished building, read again
    // when the number of stored photos changes: another library, or one gone.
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
            const [s, d, o, c, b, v, w] = await Promise.all([
                getPhotoGuideSummary(),
                getPhotoDays(),
                getOriginsByMonth(),
                getCamerasByMonth(),
                getBursts(),
                getOpened(30),
                getScoreSample(present, 100),
            ]);
            if (readFor !== rows) return;
            [summary, days, origins, cameras, bursts, opened, sample] = [s, d, o, c, b, v, w];
            wallScores = present;
            loaded = true;
        })();
    });

    const ready = $derived(hasData && loaded);
    const placeholder = $derived(
        hasData
            ? 'Reading your library…'
            : 'Drawn from your library, in this tab, once it is loaded.'
    );

    /* --- one day, one photo ----------------------------------------------- */

    const dayList = $derived(days.map((entry) => entry.date));
    let picked = $state<string | null>(null);
    /** The day on screen: the one picked, or a busy but ordinary one. */
    const day = $derived(picked && dayList.includes(picked) ? picked : pickPhotoDay(days));

    function openDay(date: string) {
        picked = date;
        document.getElementById('photos-day')?.scrollIntoView({ behavior: 'smooth' });
    }

    let dayPhotos = $state.raw<DayPhoto[]>([]);
    let selectedIndex = $state<number | null>(null);
    let hoveredIndex = $state<number | null>(null);
    let photosFor: string | null = null;
    $effect(() => {
        const current = ready ? day : null;
        if (!current) {
            photosFor = null;
            dayPhotos = [];
            return;
        }
        if (current === photosFor) return;
        photosFor = current;
        void getDayPhotos(current).then((rows) => {
            if (photosFor !== current) return;
            dayPhotos = rows;
            // Open on the first photo that is not a screenshot, if there is one.
            const first = rows.findIndex(
                (photo) => photo.subtype !== 'screenshot' && photo.subtype !== 'screen-recording'
            );
            selectedIndex = rows.length === 0 ? null : Math.max(0, first);
        });
    });

    const marks = $derived(photoMarks(dayPhotos));
    const selectedUuid = $derived(
        selectedIndex === null ? null : (dayPhotos[selectedIndex]?.uuid ?? null)
    );
    const dayVideos = $derived(dayPhotos.filter((photo) => photo.kind === 'video').length);
    const dayScreens = $derived(dayPhotos.filter((photo) => photo.subtype === 'screenshot').length);

    let storedRow = $state<StoredPhotoRow | null>(null);
    let rowFor: string | null = null;
    $effect(() => {
        const uuid = selectedUuid;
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
    const rowLines = $derived<RecordLine[]>(
        assetListing(ownRow && storedRow ? storedRow : EXAMPLE_PHOTO)
    );

    /* --- zooming out ------------------------------------------------------- */

    const busiest = $derived(
        days.reduce<PhotoDay | null>(
            (best, entry) => (!best || entry.items > best.items ? entry : best),
            null
        )
    );
    const spanDays = $derived(
        summary?.firstDate && summary.lastDate
            ? Math.round(
                  (Date.parse(`${summary.lastDate}T00:00:00Z`) -
                      Date.parse(`${summary.firstDate}T00:00:00Z`)) /
                      86_400_000
              ) + 1
            : 0
    );

    const streams = $derived(originSeries(origins, 6));
    const totalItems = $derived(summary ? summary.photos + summary.videos : 0);
    const topOrigin = $derived(streams.totals.find((entry) => entry.origin !== 'Other') ?? null);
    const screenshots = $derived(
        origins
            .filter((entry) => entry.origin === 'Screenshot')
            .reduce((sum, entry) => sum + entry.items, 0)
    );

    const lanes = $derived(cameraLanes(cameras, 8));
    const cameraCount = $derived(new Set(cameras.map((entry) => entry.camera)).size);

    const framesShot = $derived(bursts.reduce((sum, burst) => sum + burst.frames, 0));
    const biggestBurst = $derived(bursts.reduce((most, burst) => Math.max(most, burst.frames), 0));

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

    const plural = (n: number, one: string, many: string) =>
        `${n.toLocaleString()} ${n === 1 ? one : many}`;
</script>

<Seo title="Apple Photos library, explained — Buho" description={DESCRIPTION} jsonLd={articleLd} />

<GuideArticle contents={STEPS}>
    <GuideHero kicker="Photos guide" title={TITLE}>
        {#snippet lede()}
            <p>
                Photos keeps what it knows about your pictures in a database inside the library.
                This guide opens the library, reads one photo's row, rebuilds one day, then counts
                what the whole library holds, up to the scores Photos gives every picture.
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
                Photos has no export. What it knows about your pictures is in the library itself, in
                the Pictures folder of your Mac. The Finder shows the library as one file; it is a
                folder, and Buho reads two files in it.
            </p>
        </div>

        <JsonListing lines={LIBRARY_LINES} label="Inside a Photos library, folded" />

        <div class="guide-prose">
            <p>
                <code>Photos.sqlite</code> is read whole, with its write-ahead log, the
                <code>-wal</code> file: Photos writes changes there first and folds them into the database
                later, so the two together are the library as it stands. The previews are read one at
                a time, when a page shows a picture.
            </p>
            <p>
                The rest is left alone. The originals make up most of the library's size and are not
                needed to count anything. The search index and the analysis caches are Photos' own
                working files, which Apple documents no more than the database. The journals repeat
                what the database already holds.
            </p>
        </div>

        {#if ready && summary}
            <GuideNote label="In your library">
                Buho kept <strong>{plural(totalItems, 'row', 'rows')}</strong> of
                <code>ZASSET</code>{#if summary.faces > 0}
                    and <strong>{plural(summary.faces, 'face', 'faces')}</strong> of
                    <code>ZDETECTEDFACE</code>{/if}.
                {#if previews}
                    The library was dropped whole, so the pictures below are its previews.
                {:else}
                    Only the database was dropped, so the figures below go without pictures. Drop
                    the whole library to see them.
                {/if}
            </GuideNote>
        {/if}
    </GuideStep>

    <GuideStep {...step('photos-row')} kicker="ZASSET">
        <div class="guide-prose">
            <p>
                <code>Photos.sqlite</code> is a SQLite database written by Core Data, Apple's
                storage framework. Its table and column names start with a Z, and Apple documents
                none of them. A photo is one row of <code>ZASSET</code>, and a row in each of the
                tables beside it.
            </p>
            <p>
                {#if ownRow}This is the photo picked in the next step, put back into the columns it
                    came from.{:else}This one is invented.{/if}
            </p>
        </div>

        <JsonListing
            lines={rowLines}
            syntax="sqlite"
            label={ownRow ? 'The photo you picked, as the library stores it' : 'An example photo'}
        />

        <div class="guide-prose">
            <p>
                <code>ZDATECREATED</code> counts seconds from 1 January 2001 in UTC, Core Data's
                starting point, rather than from 1970. <code>ZTIMEZONEOFFSET</code> holds the offset
                where the picture was taken; Buho adds it to get the time on the clock there, the
                one every page shows. A picture without a place carries −180 in
                <code>ZLATITUDE</code>
                and
                <code>ZLONGITUDE</code>, not an empty value.
            </p>
            <p>
                Rows in the trash, in the Hidden album and the burst frames Photos does not show are
                skipped, so the counts match the library's. Faces and people are in tables of their
                own, <code>ZDETECTEDFACE</code> and <code>ZPERSON</code>. Titles, captions,
                keywords, albums and the place names Photos looked up are in the database too; Buho
                does not read them.
            </p>
        </div>
    </GuideStep>

    <GuideStep {...step('photos-day')} kicker="ZDATECREATED + ZTIMEZONEOFFSET">
        <div class="guide-prose">
            <p>
                The pictures of one day, on the clock of the place they were taken. A tick is a
                photo, a bar is a video as long as it lasted, pale marks are screenshots.
            </p>
        </div>

        <GuideFigure
            caption="Click a picture, on the line or in the sheet, to show its row in step 2. The arrows change the day."
            ready={ready && day !== null}
            {placeholder}
            placeholderHeight={240}
            bare
        >
            {#if day}
                <DayPicker days={dayList} {day} onChange={(next) => (picked = next)} />
                <DayLine
                    {marks}
                    selected={selectedIndex === null ? null : String(selectedIndex)}
                    label="Every picture of {formatDay(day)}"
                    onSelect={(id) => (selectedIndex = Number(id))}
                    onHover={(id) => (hoveredIndex = id === null ? null : Number(id))}
                />
                <DaySheet
                    photos={dayPhotos}
                    selected={selectedIndex}
                    hovered={hoveredIndex}
                    onSelect={(index) => (selectedIndex = index)}
                />
            {/if}
        </GuideFigure>

        {#if ready && day && dayPhotos.length > 0}
            <GuideNote label="In your library">
                <strong>{plural(dayPhotos.length - dayVideos, 'photo', 'photos')}</strong>
                and <strong>{plural(dayVideos, 'video', 'videos')}</strong> that day, from
                <strong>{dayPhotos[0].time.slice(0, 5)}</strong> to
                <strong>
                    {dayPhotos[dayPhotos.length - 1].time.slice(0, 5)}
                </strong>{#if dayScreens > 0}, {plural(dayScreens, 'screenshot', 'screenshots')} among
                    them{/if}.
                {#if !previews}The sheet shows times in place of pictures: only the database was
                    dropped.{/if}
            </GuideNote>
        {/if}
    </GuideStep>

    <GuideStep {...step('photos-years')} kicker="date">
        <div class="guide-prose">
            <p>
                Every day of the library, one ring per year, the oldest in the middle. A day is as
                dark as the pictures taken that day were many.
            </p>
        </div>

        <GuideFigure
            caption="January starts right of the top and the year turns clockwise. Hover a day to read it, click it to open it in step 3."
            ready={ready && days.length > 0}
            {placeholder}
            placeholderHeight={520}
        >
            <YearRings {days} selected={day} onPick={openDay} />
        </GuideFigure>

        {#if ready && busiest && spanDays > 0}
            <GuideNote label="In your library">
                Pictures on <strong>{days.length.toLocaleString()}</strong> of the
                <strong>{spanDays.toLocaleString()}</strong> days between the first and the last.
                The most in one day: <strong>{busiest.items.toLocaleString()}</strong>, on
                <strong>{formatDay(busiest.date)}</strong>.
            </GuideNote>
        {/if}
    </GuideStep>

    <GuideStep {...step('photos-apps')} kicker="ZIMPORTEDBYBUNDLEIDENTIFIER">
        <div class="guide-prose">
            <p>
                Recent versions of Photos record the app that put each picture in the library, by
                its bundle id: <code>com.apple.camera</code> for the Camera,
                <code>net.whatsapp.WhatsApp</code> for a picture saved from WhatsApp. Older pictures
                carry only a code, <code>ZIMPORTEDBY</code>, that tells the Camera from other apps.
                Pictures with neither are counted as Unknown.
            </p>
        </div>

        <GuideFigure
            caption="One layer per app, as thick as the pictures it added that month. Hover a month to read it; click an app in the legend to keep it in front."
            ready={ready && streams.months.length > 0}
            {placeholder}
            placeholderHeight={360}
        >
            <OriginStream series={streams} />
        </GuideFigure>

        {#if ready && topOrigin && totalItems > 0}
            <GuideNote label="In your library">
                <strong>{topOrigin.origin}</strong> added
                <strong>{percent(topOrigin.items / totalItems)}</strong> of the pictures{#if screenshots > 0 && topOrigin.origin !== 'Screenshot'};
                    screenshots are <strong>{percent(screenshots / totalItems)}</strong>{/if}.
            </GuideNote>
        {/if}
    </GuideStep>

    <GuideStep {...step('photos-cameras')} kicker="ZEXTENDEDATTRIBUTES.ZCAMERAMODEL">
        <div class="guide-prose">
            <p>
                The camera comes from the picture's own file, its EXIF, copied into
                <code>ZEXTENDEDATTRIBUTES</code>. Pictures saved from some messaging apps name none:
                the app removed it before sending.
            </p>
        </div>

        <GuideFigure
            caption="One lane per camera, in the order they first appear, for the eight that took the most. The stronger a cell, the busier that month was for that camera."
            ready={ready && lanes.length > 0}
            placeholder={ready ? 'No picture in this library names a camera.' : placeholder}
            placeholderHeight={260}
        >
            <CameraLanes {lanes} />
        </GuideFigure>

        {#if ready && summary && cameraCount > 0}
            <GuideNote label="In your library">
                <strong>{plural(cameraCount, 'camera', 'cameras')}</strong>;
                <strong>{plural(summary.withoutCamera, 'picture', 'pictures')}</strong>
                {summary.withoutCamera === 1 ? 'names' : 'name'} none.
            </GuideNote>
        {/if}
    </GuideStep>

    <GuideStep {...step('photos-bursts')} kicker="ZAVALANCHEUUID">
        <div class="guide-prose">
            <p>
                A burst is a series of frames that share one <code>ZAVALANCHEUUID</code>. The
                library shows one frame, the one Photos or you picked, and keeps the others out of
                sight: they are still in the database and on the disk.
            </p>
        </div>

        <GuideFigure
            caption="One column per burst, in the order shot. The dark foot is the frame shown, the column above it the frames out of sight. Click a column to open its day."
            ready={ready && bursts.length > 0}
            placeholder={ready ? 'No bursts in this library.' : placeholder}
            placeholderHeight={240}
        >
            <BurstSkyline {bursts} onPick={openDay} />
        </GuideFigure>

        {#if ready && bursts.length > 0}
            <div class="guide-tiles" aria-label="Bursts, in your library">
                <div class="guide-tile">
                    <span class="guide-tile-value">{bursts.length.toLocaleString()}</span>
                    <span class="guide-tile-label">bursts</span>
                </div>
                <div class="guide-tile">
                    <span class="guide-tile-value">{framesShot.toLocaleString()}</span>
                    <span class="guide-tile-label">frames shot</span>
                </div>
                <div class="guide-tile">
                    <span class="guide-tile-value">
                        {(framesShot - bursts.length).toLocaleString()}
                    </span>
                    <span class="guide-tile-label">frames out of sight</span>
                </div>
                <div class="guide-tile">
                    <span class="guide-tile-value">{biggestBurst.toLocaleString()}</span>
                    <span class="guide-tile-label">frames in the longest burst</span>
                </div>
            </div>
        {/if}
    </GuideStep>

    <GuideStep {...step('photos-opened')} kicker="ZVIEWCOUNT">
        <div class="guide-prose">
            <p>
                Photos counts how often each picture was opened, in <code>ZVIEWCOUNT</code>, and
                shows the count nowhere.
            </p>
        </div>

        <GuideFigure
            caption="The pictures opened most often, each as large as its count. Click one to open its day."
            ready={ready && (opened?.top.length ?? 0) > 0}
            placeholder={ready ? 'This library keeps no count of opens.' : placeholder}
            placeholderHeight={420}
            bare
        >
            <OpenedMosaic photos={opened?.top ?? []} onPick={openDay} />
        </GuideFigure>

        {#if ready && opened && opened.counted > 0 && opened.top.length > 0}
            <GuideNote label="In your library">
                <strong>{percent(opened.never / opened.counted)}</strong> of the pictures were never
                opened. The most opened,
                <strong>{plural(opened.top[0].views, 'time', 'times')}</strong>.
            </GuideNote>
        {/if}
    </GuideStep>

    <GuideStep
        {...step('photos-scores')}
        kicker="ZOVERALLAESTHETICSCORE · ZCOMPUTEDASSETATTRIBUTES"
    >
        <div class="guide-prose">
            <p>
                Photos runs its own models over every picture and stores what they return: an
                overall score from 0 to 1 on the asset, and about twenty more, from composition and
                lighting to a failure score, most from −1 to 1. The names are Apple's. What each one
                measures is not documented, and the app never shows the numbers.
            </p>
            <p>
                Below, up to a hundred photos, spread evenly through the years. Pick a score to rank
                them by it, then another, and they move to their new places.
            </p>
        </div>

        <GuideFigure
            caption="Ranked left to right, then down. The strip under each photo is its year. Photos without that score go last, faded. Click a photo to open its day."
            ready={ready && sample.length > 0 && wallScores.length > 0}
            placeholder={ready ? 'This library carries none of these scores.' : placeholder}
            placeholderHeight={560}
            bare
        >
            <ScoreWall {sample} scores={wallScores} onPick={openDay} />
        </GuideFigure>

        <div class="guide-links">
            <a class="guide-cta" href={resolve('/photos/explore')}>Open the Explorer</a>
            <a class="guide-link" href={resolve('/photos/scores')}>Every score, side by side</a>
        </div>
    </GuideStep>
</GuideArticle>
