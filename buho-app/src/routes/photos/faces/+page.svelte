<script lang="ts">
    import { dataStore } from '#lib/stores/dataStore.svelte.ts';
    import { photoPreviews } from '#lib/stores/photoPreviewsStore.svelte.ts';
    import { moduleById } from '#lib/data/modules.ts';
    import {
        getFaceCount,
        getFlipFaces,
        getFrames,
        getPeople,
        getPeopleTraits,
        getSeenOnceCount,
        type FaceGroup,
        type FlipFaces,
        type FrameFace,
        type PersonSummary,
        type PersonTraits,
    } from '#lib/data/queries/photosQueries.ts';
    import { storedPhotos } from '#lib/photos/scores.ts';
    import { MIN_FLIP_SIZE } from '#lib/photos/flipbook.ts';
    import {
        AXES,
        ORDERS,
        availableMeasures,
        measureById,
        orderFaces,
        type MeasureId,
    } from '#lib/photos/faceMeasures.ts';
    import { dropWanted } from '#lib/photos/faceCuts.ts';
    import ModuleEmptyState from '#lib/components/ModuleEmptyState.svelte';
    import LoadingOverlay from '#lib/components/LoadingOverlay.svelte';
    import InfoHint from '#lib/components/InfoHint.svelte';
    import FacePeople from '#lib/components/photos/FacePeople.svelte';
    import FaceFlip from '#lib/components/photos/FaceFlip.svelte';
    import FaceFrame from '#lib/components/photos/FaceFrame.svelte';
    import FaceField, { type FieldHover } from '#lib/components/photos/FaceField.svelte';
    import FaceTraits from '#lib/components/photos/FaceTraits.svelte';
    import FaceHoverCard from '#lib/components/photos/FaceHoverCard.svelte';

    /**
     * The face as the unit: not a person, not a photo. One person's faces —
     * or every face, or those Photos met only once — run through like a
     * flipbook in the order picked, a head turning from one profile to the
     * other; laid out on two of Photos' measures, the way the scores page lays
     * out photos; and the people compared trait by trait. Shown as Photos
     * measured or guessed it; nothing is read into it.
     */

    const module = moduleById('photos');
    const dbReady = $derived(dataStore.loaded.photos && !dataStore.isLoading);
    const stored = $derived(storedPhotos(dataStore.inventory));

    let people = $state.raw<PersonSummary[]>([]);
    let traits = $state.raw<PersonTraits[]>([]);
    let seenOnce = $state(0);
    let allFaces = $state(0);
    let loading = $state(true);
    let group = $state.raw<FaceGroup | null>(null);
    let flip = $state.raw<FlipFaces>({ faces: [], total: 0 });
    let frames = $state.raw(new Map<string, FrameFace[]>());
    let flipLoading = $state(false);
    let order = $state<MeasureId>('turn');
    let blend = $state(false);
    let index = $state(0);
    let axisX = $state<MeasureId>('turn');
    let axisY = $state<MeasureId>('tilt');
    /** Which axis the next measure picked goes to. */
    let armed = $state<'x' | 'y'>('x');
    let hover = $state<FieldHover | null>(null);
    let rightHeight = $state(0);

    /** How many people the traits put side by side: enough to compare, few enough to see. */
    const TRAIT_PEOPLE = 40;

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
        void Promise.all([getPeople(), getPeopleTraits(), getSeenOnceCount(), getFaceCount()]).then(
            ([found, summed, once, count]) => {
                people = found;
                traits = summed;
                seenOnce = once;
                allFaces = count;
                loading = false;
                if (!group) {
                    group = found[0]
                        ? { personKey: found[0].personKey }
                        : once
                          ? { seenOnce: true }
                          : null;
                }
            }
        );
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
                const usable = availableMeasures(found.faces);
                if (!usable.includes(order)) order = usable.includes('date') ? 'date' : usable[0];
                index = land(orderFaces(found.faces, measureById(order)));
                landing = null;
                flipLoading = false;
            }
        );
    });

    const time = (taken: string) => new Date(taken.replace(' ', 'T')).getTime();

    function land(ordered: FlipFaces['faces']): number {
        if (!landing || !ordered.length) return 0;
        const exact = ordered.findIndex((f) => f.uuid === landing!.uuid);
        if (exact >= 0) return exact;
        // Too small to enlarge: the face nearest it in time instead.
        const at = time(landing.taken);
        let best = 0;
        ordered.forEach((f, i) => {
            if (Math.abs(time(f.taken) - at) < Math.abs(time(ordered[best].taken) - at)) best = i;
        });
        return best;
    }

    const measure = $derived(measureById(order));
    const faces = $derived(orderFaces(flip.faces, measure));
    const face = $derived(faces[index] ?? null);
    const usable = $derived(new Set(availableMeasures(flip.faces)));

    /** Another order, the same face shown. */
    function reorder(id: MeasureId) {
        const uuid = face?.uuid;
        const next = orderFaces(flip.faces, measureById(id));
        order = id;
        index = Math.max(
            0,
            next.findIndex((f) => f.uuid === uuid)
        );
    }

    function pickAxis(id: MeasureId) {
        if (armed === 'x') {
            if (id === axisY) axisY = axisX;
            axisX = id;
            armed = 'y';
        } else {
            if (id === axisX) axisX = axisY;
            axisY = id;
            armed = 'x';
        }
    }

    const selectedKey = $derived(group && 'personKey' in group ? group.personKey : null);
    const listedPerson = $derived(people.find((p) => p.personKey === selectedKey) ?? null);
    /** Someone reached from a photo who has too few faces to be listed. */
    const extra = $derived.by((): PersonSummary | null => {
        if (!selectedKey || listedPerson) return null;
        const first = flip.faces[0];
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
        group && 'personKey' in group ? (listedPerson?.name ?? extra?.name ?? null) : null
    );
    const title = $derived(
        !group
            ? ''
            : 'seenOnce' in group
              ? 'Seen once'
              : 'everyone' in group
                ? 'All faces'
                : (name ?? 'Someone not named')
    );

    /** The people the traits compare: those met most, and whoever is picked. */
    const compared = $derived.by(() => {
        const top = traits.slice(0, TRAIT_PEOPLE);
        const picked = traits.find((p) => p.personKey === selectedKey);
        return picked && !top.includes(picked) ? [...top, picked] : top;
    });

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

    const hovered = $derived(
        hover ? (flip.faces.find((f) => f.uuid === hover!.uuid) ?? null) : null
    );
    /** The traits take what they need, up to two fifths of the column; the field the rest. */
    const traitsRoom = $derived(Math.max(120, Math.round(rightHeight * 0.42) - 48));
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
                {allFaces}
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
                    <h2 class:unnamed={!name && group != null && 'personKey' in group}>
                        {title}
                    </h2>
                    <span class="sub">
                        {flip.faces.length.toLocaleString()}
                        {flip.faces.length === 1 ? 'face' : 'faces'}
                        {#if flip.total > flip.faces.length}
                            of {flip.total.toLocaleString()}
                        {/if}
                    </span>
                    <InfoHint
                        text="Only the faces large enough to be seen once enlarged are kept, each sized so it lands in the same place, and levelled unless they are ordered by tilt. Drag along the bars to run through them: each bar is a face, as tall as what they are ordered by."
                    />
                </header>
                <div class="controls">
                    <div class="chips" role="group" aria-label="Order the faces by">
                        {#each ORDERS.filter((id) => usable.has(id)) as id (id)}
                            <button
                                type="button"
                                class="chip"
                                class:on={order === id}
                                title={measureById(id).hint}
                                onclick={() => reorder(id)}
                            >
                                {measureById(id).short}
                            </button>
                        {/each}
                    </div>
                    <button
                        type="button"
                        class="chip blend"
                        class:on={blend}
                        aria-pressed={blend}
                        title="Lay the faces nearest in this order over one another"
                        onclick={() => (blend = !blend)}
                    >
                        Blend
                    </button>
                </div>
                {#if faces.length}
                    <FaceFlip
                        {faces}
                        {index}
                        {measure}
                        {blend}
                        level={order !== 'tilt'}
                        {name}
                        onIndex={(i) => (index = i)}
                    />
                {:else if !flipLoading}
                    <p class="empty">None of these faces is large enough to enlarge.</p>
                {/if}
            </section>
            <section class="panel photo" aria-label="The photo it is in">
                <FaceFrame {face} frame={face ? (frames.get(face.asset) ?? []) : []} onHop={hop} />
            </section>
        </div>

        <div class="right" bind:clientHeight={rightHeight}>
            <section class="panel field" aria-label="Faces on two axes">
                <header>
                    <h3>Faces on two axes</h3>
                    <div class="axes" role="group" aria-label="Axes">
                        <button
                            type="button"
                            class="slot"
                            class:armed={armed === 'x'}
                            onclick={() => (armed = 'x')}
                        >
                            ↔ {measureById(axisX).label}
                        </button>
                        <button
                            type="button"
                            class="slot"
                            class:armed={armed === 'y'}
                            onclick={() => (armed = 'y')}
                        >
                            ↕ {measureById(axisY).label}
                        </button>
                    </div>
                    <div class="chips" role="group" aria-label="Measures">
                        {#each AXES.filter((id) => usable.has(id)) as id (id)}
                            <button
                                type="button"
                                class="chip"
                                class:on={id === axisX || id === axisY}
                                title={measureById(id).hint}
                                onclick={() => pickAxis(id)}
                            >
                                {measureById(id).short}{id === axisX
                                    ? ' ↔'
                                    : id === axisY
                                      ? ' ↕'
                                      : ''}
                            </button>
                        {/each}
                    </div>
                    <InfoHint
                        text="Each face takes a tile, as close as it can get to where its two measures put it, drawn as it was in its photo. Pick an axis, then a measure. A click shows that face in the flipbook."
                    />
                </header>
                <div class="field-body">
                    {#if flip.faces.length}
                        <FaceField
                            faces={flip.faces}
                            x={measureById(axisX)}
                            y={measureById(axisY)}
                            current={face?.uuid ?? null}
                            onPick={(uuid) => {
                                const there = faces.findIndex((f) => f.uuid === uuid);
                                if (there >= 0) index = there;
                            }}
                            onHover={(h) => (hover = h)}
                        />
                    {/if}
                </div>
            </section>
            {#if compared.length > 1}
                <section class="panel traits" aria-label="People, trait by trait">
                    <header>
                        <h3>Who smiles most, faces the camera, tilts the head…</h3>
                        <InfoHint
                            text="Each row puts the people Photos met most side by side, from the least to the most: some rows count Photos’ guesses face by face, others what it measured on a typical face. Hover someone to find them on every row; click to run through their faces."
                        />
                    </header>
                    <FaceTraits
                        people={compared}
                        selected={selectedKey}
                        maxHeight={traitsRoom}
                        onPick={(personKey) => {
                            landing = null;
                            group = { personKey };
                        }}
                    />
                </section>
            {/if}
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
        grid-template-columns: clamp(18rem, 26vw, 25rem) minmax(0, 1fr);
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
        flex: 1 1 66%;
    }

    .photo {
        flex: 1 1 34%;
    }

    .field {
        flex: 1 1 auto;
        min-height: 12rem;
    }

    .traits {
        flex: none;
    }

    header {
        flex: none;
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 0.35rem 0.6rem;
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

    .controls {
        flex: none;
        display: flex;
        align-items: center;
        gap: 0.5rem;
    }

    .chips {
        display: flex;
        flex-wrap: wrap;
        gap: 0.3rem;
    }

    .chip {
        height: 1.6rem;
        padding: 0 0.6rem;
        border-radius: 999px;
        border: 1px solid hsl(var(--border));
        background: hsl(var(--card));
        font-size: 0.72rem;
        white-space: nowrap;
        cursor: pointer;
        transition:
            background 120ms,
            border-color 120ms;
    }

    .chip:hover {
        border-color: var(--module-peak);
    }

    .chip.on {
        border-color: var(--module-peak);
        background: var(--module-soft);
        color: var(--module-accent);
        font-weight: 600;
    }

    .chip.blend {
        margin-left: auto;
    }

    .axes {
        display: flex;
        gap: 0.35rem;
    }

    .slot {
        height: 1.75rem;
        padding: 0 0.7rem;
        border-radius: 999px;
        border: 2px solid hsl(var(--border));
        background: hsl(var(--card));
        font-size: 0.75rem;
        font-weight: 600;
        cursor: pointer;
    }

    .slot.armed {
        border-color: hsl(var(--foreground));
    }

    .field-body {
        flex: 1;
        min-height: 0;
    }

    @media (max-width: 1023px) {
        .faces-page.ready {
            height: auto;
            grid-template-columns: minmax(0, 1fr);
        }

        .flip {
            min-height: 28rem;
        }

        .photo {
            min-height: 18rem;
        }

        .right {
            min-height: 48rem;
        }
    }
</style>
