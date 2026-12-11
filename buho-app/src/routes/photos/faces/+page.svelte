<script lang="ts">
    import { dataStore } from '#lib/stores/dataStore.svelte.ts';
    import { photoPreviews } from '#lib/stores/photoPreviewsStore.svelte.ts';
    import { themeStore } from '#lib/stores/themeStore.svelte.ts';
    import { moduleById } from '#lib/data/modules.ts';
    import {
        getFlipFaces,
        getFrames,
        getPeople,
        getSeenOnceCount,
        type FaceGroup,
        type FlipFaces,
        type FrameFace,
        type PersonSummary,
    } from '#lib/data/queries/photosQueries.ts';
    import type { FaceAttributeId } from '#lib/types/photos.ts';
    import { storedPhotos } from '#lib/photos/scores.ts';
    import { ATTRIBUTE_LABELS, codeLabel, codeText } from '#lib/photos/faces.ts';
    import {
        MIN_FLIP_SIZE,
        codeSlot,
        companions,
        faceCounts,
        guessTracks,
        type Companion,
    } from '#lib/photos/flipbook.ts';
    import { dropWanted } from '#lib/photos/faceCuts.ts';
    import { categoricalColor, otherColor } from '#lib/utils/dimensionColors.ts';
    import ModuleEmptyState from '#lib/components/ModuleEmptyState.svelte';
    import LoadingOverlay from '#lib/components/LoadingOverlay.svelte';
    import InfoHint from '#lib/components/InfoHint.svelte';
    import FacePeople from '#lib/components/photos/FacePeople.svelte';
    import FaceFlip from '#lib/components/photos/FaceFlip.svelte';
    import FaceFrame from '#lib/components/photos/FaceFrame.svelte';
    import FaceWall from '#lib/components/photos/FaceWall.svelte';
    import FaceTracks, { type TrackHover } from '#lib/components/photos/FaceTracks.svelte';
    import FaceHoverCard from '#lib/components/photos/FaceHoverCard.svelte';

    /**
     * The face as the unit: not a person, not a photo. One person's faces —
     * or every face Photos met only once — run through like a flipbook, with
     * what Photos guessed from each one laid out under it face by face, the
     * photo the face is in and the other faces there, a click away from their
     * own flipbook. Shown as Photos stored it; nothing is read into it.
     */

    const module = moduleById('photos');
    const dbReady = $derived(dataStore.loaded.photos && !dataStore.isLoading);
    const stored = $derived(storedPhotos(dataStore.inventory));

    let people = $state.raw<PersonSummary[]>([]);
    let seenOnce = $state(0);
    let loading = $state(true);
    let group = $state.raw<FaceGroup | null>(null);
    let flip = $state.raw<FlipFaces>({ faces: [], total: 0 });
    let frames = $state.raw(new Map<string, FrameFace[]>());
    let flipLoading = $state(false);
    let index = $state(0);
    let colourBy = $state<FaceAttributeId | null>('age');
    let hover = $state<TrackHover | null>(null);
    let rightHeight = $state(0);

    /** Where to land once the next group is read: a face, or failing that the nearest moment. */
    let landing: { uuid: string; taken: string } | null = null;

    let readFor = -1;
    $effect(() => {
        const rows = stored;
        if (!dbReady) {
            readFor = -1;
            return;
        }
        if (readFor === rows) return;
        readFor = rows;
        loading = true;
        void Promise.all([getPeople(), getSeenOnceCount()]).then(([found, once]) => {
            people = found;
            seenOnce = once;
            loading = false;
            if (!group || ('personKey' in group && !found.length)) {
                group = found[0]
                    ? { personKey: found[0].personKey }
                    : once
                      ? { seenOnce: true }
                      : null;
            }
        });
    });

    let flipSeq = 0;
    $effect(() => {
        const next = group;
        if (!dbReady || !next) return;
        const run = ++flipSeq;
        flipLoading = true;
        dropWanted();
        void Promise.all([getFlipFaces(next, MIN_FLIP_SIZE), getFrames(next)]).then(
            ([found, shots]) => {
                if (run !== flipSeq) return;
                flip = found;
                frames = shots;
                index = land(found);
                landing = null;
                flipLoading = false;
            }
        );
    });

    const time = (taken: string) => new Date(taken.replace(' ', 'T')).getTime();

    function land(found: FlipFaces): number {
        if (!landing || !found.faces.length) return 0;
        const exact = found.faces.findIndex((f) => f.uuid === landing!.uuid);
        if (exact >= 0) return exact;
        // Too small to flip through: the face nearest it in time instead.
        const at = time(landing.taken);
        let best = 0;
        found.faces.forEach((f, i) => {
            if (Math.abs(time(f.taken) - at) < Math.abs(time(found.faces[best].taken) - at)) {
                best = i;
            }
        });
        return best;
    }

    const faces = $derived(flip.faces);
    const face = $derived(faces[index] ?? null);
    const tracks = $derived(guessTracks(faces));
    const companionsOf = $derived(companions(faces, frames));
    const crowd = $derived(faceCounts(faces, frames));
    const colourTrack = $derived(tracks.find((t) => t.attribute === colourBy) ?? tracks[0] ?? null);
    const rings = $derived.by(() => {
        void themeStore.theme;
        const track = colourTrack;
        if (!track) return faces.map(() => null);
        return track.values.map((code) => {
            if (code == null) return null;
            const slot = codeSlot(track.attribute, code);
            return slot == null ? otherColor() : categoricalColor(slot);
        });
    });
    const legend = $derived.by(() => {
        void themeStore.theme;
        const track = colourTrack;
        if (!track) return [];
        return track.codes.map((code) => {
            const slot = codeSlot(track.attribute, code);
            return {
                code,
                label: codeText(track.attribute, code),
                known: codeLabel(track.attribute, code) != null,
                color: slot == null ? otherColor() : categoricalColor(slot),
            };
        });
    });

    const selectedKey = $derived(group && 'personKey' in group ? group.personKey : null);
    const listedPerson = $derived(people.find((p) => p.personKey === selectedKey) ?? null);
    /** Someone reached from a photo who has too few faces to be listed. */
    const extra = $derived.by((): PersonSummary | null => {
        if (!selectedKey || listedPerson) return null;
        const first = faces[0];
        const named = [...frames.values()].flat().find((f) => f.personKey === selectedKey);
        return {
            personKey: selectedKey,
            name: named?.person ?? null,
            faces: flip.total,
            face: first
                ? {
                      asset: first.asset,
                      centerX: first.centerX,
                      centerY: first.centerY,
                      size: first.size,
                  }
                : null,
        };
    });
    const name = $derived(
        group && 'seenOnce' in group ? null : (listedPerson?.name ?? extra?.name ?? null)
    );
    const title = $derived(
        group && 'seenOnce' in group ? 'Seen once' : (name ?? 'Someone not named')
    );
    const span = $derived(
        faces.length
            ? `${faces[0].taken.slice(0, 4)} → ${faces[faces.length - 1].taken.slice(0, 4)}`
            : ''
    );

    function hop(other: FrameFace) {
        if (!face) return;
        const next: FaceGroup =
            other.personKey && other.personFaces >= 2
                ? { personKey: other.personKey }
                : { seenOnce: true };
        const same =
            group &&
            (('seenOnce' in next && 'seenOnce' in group) ||
                ('personKey' in next &&
                    'personKey' in group &&
                    next.personKey === group.personKey));
        if (same) {
            const there = faces.findIndex((f) => f.uuid === other.uuid);
            if (there >= 0) index = there;
            return;
        }
        landing = { uuid: other.uuid, taken: face.taken };
        group = next;
    }

    /** To a companion, in the shared photo nearest the face shown. */
    function hopTo(companion: Companion) {
        let best = -1;
        companion.present.forEach((here, i) => {
            if (here && (best < 0 || Math.abs(i - index) < Math.abs(best - index))) best = i;
        });
        if (best < 0) return;
        const shot = frames.get(faces[best].asset) ?? [];
        const other = shot.find((f) => f.personKey === companion.personKey);
        if (!other) return;
        landing = { uuid: other.uuid, taken: faces[best].taken };
        group = { personKey: companion.personKey };
    }

    function describe(i: number): string {
        const track = colourTrack;
        const code = track?.values[i];
        if (!track) return '';
        const label = ATTRIBUTE_LABELS[track.attribute];
        return code == null
            ? `${label}: Photos made no guess`
            : `${label}, as Photos guessed: ${codeText(track.attribute, code)}`;
    }

    const hovered = $derived(hover ? (faces[hover.index] ?? null) : null);
    /** The tracks take what they need, up to a little over half the column; the wall the rest. */
    const tracksRoom = $derived(Math.max(160, Math.round(rightHeight * 0.56) - 24));
</script>

<div class="faces-page" class:ready={dbReady && !loading && (people.length > 0 || seenOnce > 0)}>
    {#if !dbReady}
        <ModuleEmptyState {module} />
    {:else if loading}
        <div class="loading"><LoadingOverlay message="Reading the faces..." /></div>
    {:else if !people.length && !seenOnce}
        <p class="empty">
            Photos found no faces in this library, or has not looked for them yet: it does so on the
            device, over time.
        </p>
    {:else}
        <div class="people-row">
            <FacePeople
                {people}
                {extra}
                {seenOnce}
                {group}
                onPick={(next) => {
                    landing = null;
                    group = next;
                }}
            />
        </div>

        <div class="left">
            <section class="panel flip" aria-label="One face at a time">
                <header>
                    <h2 class:unnamed={!name && !(group && 'seenOnce' in group)}>{title}</h2>
                    <span class="sub">
                        {faces.length.toLocaleString()}
                        {faces.length === 1 ? 'face' : 'faces'}
                        {#if flip.total > faces.length}
                            of {flip.total.toLocaleString()}
                        {/if}
                        {#if span}· {span}{/if}
                    </span>
                    <InfoHint
                        text="Only the faces large enough to be seen once enlarged are kept. Each is turned so the head stands level, and sized so every face lands in the same place: drag the slider, or across the tracks, to watch them change."
                    />
                </header>
                {#if faces.length}
                    <FaceFlip {faces} {index} {name} onIndex={(i) => (index = i)} />
                {:else if !flipLoading}
                    <p class="empty">None of these faces is large enough to enlarge.</p>
                {/if}
            </section>
            <section class="panel photo" aria-label="The photo it is in">
                <FaceFrame {face} frame={face ? (frames.get(face.asset) ?? []) : []} onHop={hop} />
            </section>
        </div>

        <div class="right" bind:clientHeight={rightHeight}>
            <section class="panel wall" aria-label="Every face, in time">
                <header>
                    <h3>Every face, stacked by when it was taken</h3>
                    {#if colourTrack}
                        <ul
                            class="legend"
                            aria-label="Rings: {ATTRIBUTE_LABELS[colourTrack.attribute]}"
                        >
                            <li class="what">
                                {ATTRIBUTE_LABELS[colourTrack.attribute]}, as Photos guessed
                            </li>
                            {#each legend as item (item.code)}
                                <li>
                                    <span class="swatch" style:background={item.color}
                                    ></span>{item.label}
                                    {#if item.known}<span class="code">{item.code}</span>{/if}
                                </li>
                            {/each}
                        </ul>
                    {/if}
                </header>
                <div class="wall-body">
                    {#if faces.length}
                        <FaceWall
                            {faces}
                            {index}
                            {rings}
                            {describe}
                            onIndex={(i) => (index = i)}
                            onHover={(h) => (hover = h)}
                        />
                    {/if}
                </div>
            </section>
            <section class="panel tracks" aria-label="Face by face">
                {#if faces.length}
                    <FaceTracks
                        {faces}
                        {tracks}
                        companions={companionsOf}
                        {crowd}
                        {index}
                        colourBy={colourTrack?.attribute ?? null}
                        maxHeight={tracksRoom}
                        onIndex={(i) => (index = i)}
                        onHover={(h) => (hover = h)}
                        onColourBy={(attribute) => (colourBy = attribute)}
                        onHop={hopTo}
                    />
                {/if}
            </section>
        </div>

        {#if !photoPreviews.available}
            <p class="note">
                Only the database was dropped, so the faces stay blank: drop the whole Photos
                library to see them.
            </p>
        {/if}
    {/if}

    {#if hover && hovered}
        <FaceHoverCard
            asset={hovered.asset}
            taken={hovered.taken}
            text={hover.text}
            clientX={hover.clientX}
            clientY={hover.clientY}
        />
    {/if}
</div>

<style>
    .faces-page {
        height: 100%;
        box-sizing: border-box;
        padding: 0.75rem 1rem 1rem;
    }

    /* The grid only once there are faces: the welcome and the loading screen
       take the whole page. */
    .faces-page.ready {
        display: grid;
        grid-template-columns: clamp(18rem, 25vw, 24rem) minmax(0, 1fr);
        grid-template-rows: auto minmax(0, 1fr) auto;
        gap: 0.75rem;
    }

    .people-row,
    .note {
        grid-column: 1 / -1;
    }

    .loading {
        position: relative;
        height: 100%;
        display: flex;
        align-items: center;
        justify-content: center;
    }

    .empty,
    .note {
        margin: 0;
        font-size: 0.8125rem;
        color: hsl(var(--muted-foreground));
    }

    .left,
    .right {
        min-height: 0;
        display: flex;
        flex-direction: column;
        gap: 0.75rem;
    }

    .panel {
        border: 1px solid hsl(var(--border));
        border-radius: var(--radius-lg);
        background: hsl(var(--card));
        padding: 0.75rem;
        min-height: 0;
        display: flex;
        flex-direction: column;
        gap: 0.5rem;
    }

    .flip {
        flex: 1 1 58%;
    }

    .photo {
        flex: 1 1 42%;
    }

    .wall {
        flex: 1 1 auto;
        min-height: 8rem;
    }

    .tracks {
        flex: none;
    }

    header {
        flex: none;
        display: flex;
        flex-wrap: wrap;
        align-items: baseline;
        gap: 0.25rem 0.6rem;
    }

    h2 {
        margin: 0;
        font-family: var(--font-display);
        font-size: var(--text-subheading);
        font-weight: 600;
        letter-spacing: -0.01em;
        color: hsl(var(--heading));
    }

    h2.unnamed {
        color: hsl(var(--muted-foreground));
    }

    h3 {
        margin: 0;
        font-size: 0.8125rem;
        font-weight: 600;
        color: hsl(var(--heading));
    }

    .sub {
        font-size: 0.75rem;
        color: hsl(var(--muted-foreground));
        font-variant-numeric: tabular-nums;
    }

    .legend {
        display: flex;
        flex-wrap: wrap;
        gap: 0.2rem 0.75rem;
        margin: 0 0 0 auto;
        padding: 0;
        list-style: none;
        font-size: 0.7rem;
    }

    .legend li {
        display: inline-flex;
        align-items: center;
        gap: 0.3rem;
    }

    .legend .what {
        color: hsl(var(--muted-foreground));
    }

    .legend .code {
        font-family: var(--font-mono);
        font-size: 0.62rem;
        color: hsl(var(--muted-foreground));
    }

    .swatch {
        width: 0.6rem;
        height: 0.6rem;
        border-radius: 999px;
    }

    .wall-body {
        flex: 1;
        min-height: 0;
    }

    @media (max-width: 1023px) {
        .faces-page.ready {
            height: auto;
            grid-template-columns: minmax(0, 1fr);
        }

        .flip {
            min-height: 24rem;
        }

        .photo {
            min-height: 18rem;
        }

        .right {
            min-height: 40rem;
        }
    }
</style>
