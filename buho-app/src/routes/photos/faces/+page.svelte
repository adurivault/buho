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
        getPrintedFaces,
        getSeenOnceCount,
        type FaceGroup,
        type FlipFaces,
        type FrameFace,
        type PersonSummary,
        type PersonTraits,
        type PrintedFace,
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
    import {
        indexLookAlikes,
        libraryTwins,
        lookAlikesOf,
        strangerTwin,
    } from '#lib/photos/lookAlikes.ts';
    import { faceMap } from '#lib/stores/faceMapStore.svelte.ts';
    import { themeStore } from '#lib/stores/themeStore.svelte.ts';
    import {
        categoricalColor,
        otherColor,
        wideCategoricalColor,
    } from '#lib/utils/dimensionColors.ts';
    import { COLOURINGS, mapColouring, type MapColouring } from '#lib/photos/mapColours.ts';
    import { toFlat } from '#lib/photos/projection.ts';
    import { peakColor } from '#lib/visualizations/themeColors.ts';
    import { interpolateLab } from 'd3';
    import ModuleEmptyState from '#lib/components/ModuleEmptyState.svelte';
    import LoadingOverlay from '#lib/components/LoadingOverlay.svelte';
    import InfoHint from '#lib/components/InfoHint.svelte';
    import FacePeople from '#lib/components/photos/FacePeople.svelte';
    import FaceFlip from '#lib/components/photos/FaceFlip.svelte';
    import FaceFrame from '#lib/components/photos/FaceFrame.svelte';
    import FaceField, { type FieldHover } from '#lib/components/photos/FaceField.svelte';
    import FaceTraits from '#lib/components/photos/FaceTraits.svelte';
    import FaceHoverCard from '#lib/components/photos/FaceHoverCard.svelte';
    import FaceMap from '#lib/components/photos/FaceMap.svelte';
    import FaceLookAlikes from '#lib/components/photos/FaceLookAlikes.svelte';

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
    /** What the right-hand field shows: faces on two measures, or by resemblance. */
    let view = $state<'measures' | 'resemblance'>('resemblance');
    /** The map's arrangement: islands of look-alikes, or the prints' two principal directions. */
    let arrangement = $state<'islands' | 'principal'>('islands');
    /** Whether the map is a flat map or a space to turn. */
    let space = $state(false);
    let colouring = $state<MapColouring>('person');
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
        // The map takes a few seconds in a worker: started now, ready by the time it is looked at.
        void getPrintedFaces().then((printed) => {
            faceMap.compute(printed);
            if (printed.length < 3) view = 'measures';
        });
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

    /**
     * To another face: the flipbook moves to it if it is in the group shown,
     * else runs through its person's faces — or the faces met once — from it.
     */
    function goTo(other: Pick<FrameFace, 'uuid' | 'personKey' | 'personFaces'>, taken: string) {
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
        landing = { uuid: other.uuid, taken };
        group = next;
    }

    function hop(other: FrameFace) {
        if (face) goTo(other, face.taken);
    }

    // --- Resemblance ------------------------------------------------------------

    const resemblance = $derived(
        faceMap.vectors && faceMap.faces.length
            ? indexLookAlikes(faceMap.faces, faceMap.vectors)
            : null
    );
    const palette = $derived.by(() => {
        void themeStore.theme;
        // Young or early in the palette's yellow, old or late in its violet:
        // two hues apart in lightness, so the ends tell apart on either theme.
        const ramp = interpolateLab(categoricalColor(3), categoricalColor(6));
        return {
            categorical: categoricalColor,
            wide: wideCategoricalColor,
            ramp: (t: number) => ramp(Math.max(0, Math.min(1, t))),
            mix: (from: string, to: string, t: number) => interpolateLab(from, to)(t),
            neutral: otherColor(),
            highlight: peakColor('photos'),
        };
    });
    const colours = $derived(mapColouring(colouring, faceMap.faces, palette, selectedKey));
    /**
     * What the map draws: the arrangement picked, flat or in space; until the
     * islands have settled, the principal directions stand in for them.
     */
    const mapPositions = $derived.by(() => {
        const principal = faceMap.principal;
        const n = faceMap.faces.length;
        const flat = principal ? toFlat(principal, n) : null;
        if (arrangement === 'principal') return space ? principal : flat;
        return space ? (faceMap.islands3 ?? principal) : (faceMap.islands ?? flat);
    });
    /** What is still being worked out for the arrangement shown, in words; null once it is there. */
    const forming = $derived.by(() => {
        if (arrangement === 'principal') return null;
        if (space ? faceMap.islands3 : faceMap.islands) return null;
        if (faceMap.stage === 'neighbours' || faceMap.stage === 'idle') {
            return `Comparing ${faceMap.faces.length.toLocaleString()} faceprints…`;
        }
        const share = `${Math.round(faceMap.progress * 100).toLocaleString()}%`;
        return faceMap.stage === 'space'
            ? `Settling the islands in space… ${share}`
            : `Settling the islands… ${share}`;
    });
    const lookAlikes = $derived(
        resemblance && selectedKey ? lookAlikesOf(resemblance, selectedKey) : []
    );
    const stranger = $derived(
        resemblance && selectedKey ? strangerTwin(resemblance, selectedKey) : null
    );
    const twins = $derived(resemblance && !selectedKey ? libraryTwins(resemblance) : []);
    /** Whether a face on the map is one of the group the flipbook runs through. */
    const picked = $derived.by(() => {
        const shown = group;
        if (!shown || 'everyone' in shown) return () => false;
        if ('seenOnce' in shown) return (f: PrintedFace) => !f.personKey || f.personFaces < 2;
        return (f: PrintedFace) => f.personKey === shown.personKey;
    });

    function pickOnMap(picked: PrintedFace) {
        goTo(picked, picked.taken);
    }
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
            <section class="panel field" aria-label="Faces on two axes, or by resemblance">
                <header>
                    <div class="views" role="group" aria-label="What the faces are placed by">
                        <button
                            type="button"
                            class:on={view === 'resemblance'}
                            aria-pressed={view === 'resemblance'}
                            disabled={faceMap.faces.length < 3}
                            onclick={() => (view = 'resemblance')}
                        >
                            By resemblance
                        </button>
                        <button
                            type="button"
                            class:on={view === 'measures'}
                            aria-pressed={view === 'measures'}
                            onclick={() => (view = 'measures')}
                        >
                            On two axes
                        </button>
                    </div>
                    {#if view === 'resemblance'}
                        <div class="views small" role="group" aria-label="Arrangement">
                            <button
                                type="button"
                                class:on={arrangement === 'islands'}
                                aria-pressed={arrangement === 'islands'}
                                title="Each face near the faces most like it: islands of look-alikes"
                                onclick={() => (arrangement = 'islands')}
                            >
                                Islands
                            </button>
                            <button
                                type="button"
                                class:on={arrangement === 'principal'}
                                aria-pressed={arrangement === 'principal'}
                                title="The directions the faceprints vary most along (PCA): broad trends, not islands"
                                onclick={() => (arrangement = 'principal')}
                            >
                                PCA
                            </button>
                        </div>
                        <div class="views small" role="group" aria-label="Flat or in space">
                            <button
                                type="button"
                                class:on={!space}
                                aria-pressed={!space}
                                onclick={() => (space = false)}
                            >
                                Flat
                            </button>
                            <button
                                type="button"
                                class:on={space}
                                aria-pressed={space}
                                title="In space: drag to turn it, double-click to set it back"
                                onclick={() => (space = true)}
                            >
                                3D
                            </button>
                        </div>
                        <div class="chips" role="group" aria-label="Colour the faces by">
                            {#each COLOURINGS as option (option.id)}
                                <button
                                    type="button"
                                    class="chip"
                                    class:on={colouring === option.id}
                                    onclick={() => (colouring = option.id)}
                                >
                                    {option.label}
                                </button>
                            {/each}
                        </div>
                        <InfoHint
                            text="Each dot is a face. In Islands, each sits near the faces whose faceprints — the vectors Photos’ face model keeps for every face, read from the library in this tab — are most alike: Photos’ people come out as islands, and where two touch, two people look alike. PCA lays them along the directions the prints vary most. In 3D, drag to turn the space; double-click to set it back. The faces of the group shown are the larger dots."
                        />
                    {:else}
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
                    {/if}
                </header>
                {#if view === 'resemblance'}
                    <div class="resemblance">
                        <div class="map-body">
                            <FaceMap
                                faces={faceMap.faces}
                                positions={mapPositions}
                                dims={space ? 3 : 2}
                                colourOf={colours.colourOf}
                                {picked}
                                current={face?.uuid ?? null}
                                onPick={pickOnMap}
                                onHover={(h) => (hover = h)}
                            />
                            {#if forming}
                                <span class="forming">{forming}</span>
                            {/if}
                            <ul class="legend" aria-label="Colours">
                                {#if colours.guessed}<li class="what">As Photos guessed</li>{/if}
                                {#each colours.legend as item, i (i)}
                                    <li>
                                        <span class="swatch" style:background={item.colour}></span>
                                        {item.label}
                                    </li>
                                {/each}
                                {#if colours.scale}
                                    <li class="scale">
                                        <span
                                            class="ramp"
                                            style:background="linear-gradient(to right, {colours.scale.colours.join(
                                                ', '
                                            )})"
                                        ></span>
                                        {#each colours.scale.ticks as tick (tick.label)}
                                            <span class="tick" style:left="{tick.at * 100}%">
                                                {tick.label}
                                            </span>
                                        {/each}
                                    </li>
                                {/if}
                            </ul>
                        </div>
                        <FaceLookAlikes {name} {lookAlikes} {stranger} {twins} onPick={pickOnMap} />
                    </div>
                {:else}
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
                {/if}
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

    {#if hover}
        <FaceHoverCard
            face={hover.face}
            taken={hover.taken}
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

    .views {
        display: flex;
        padding: 2px;
        border-radius: 999px;
        background: hsl(var(--muted));
    }

    .views button {
        height: 1.6rem;
        padding: 0 0.75rem;
        border: 0;
        border-radius: 999px;
        background: none;
        font-size: 0.75rem;
        color: hsl(var(--muted-foreground));
        cursor: pointer;
    }

    .views button.on {
        background: hsl(var(--card));
        color: var(--module-accent);
        font-weight: 600;
        box-shadow: 0 1px 2px hsl(0 0% 0% / 0.12);
    }

    .views button:disabled {
        cursor: default;
        opacity: 0.5;
    }

    .legend {
        position: absolute;
        left: 0.25rem;
        right: 0.25rem;
        bottom: 0.1rem;
        display: flex;
        flex-wrap: wrap;
        gap: 0.15rem 0.6rem;
        margin: 0;
        padding: 0;
        list-style: none;
        font-size: 0.68rem;
        pointer-events: none;
    }

    .legend .what {
        color: hsl(var(--muted-foreground));
    }

    /* A ramp: the colours as a bar, the years above where they fall. */
    .legend .scale {
        position: relative;
        display: block;
        width: min(22rem, 60%);
        height: 1.5rem;
    }

    .legend .ramp {
        position: absolute;
        left: 0;
        right: 0;
        bottom: 0;
        height: 0.45rem;
        border-radius: 999px;
    }

    .legend .tick {
        position: absolute;
        bottom: 0.55rem;
        transform: translateX(-50%);
        font-size: 0.62rem;
        color: hsl(var(--muted-foreground));
        font-variant-numeric: tabular-nums;
    }

    .views.small button {
        height: 1.4rem;
        padding: 0 0.6rem;
        font-size: 0.7rem;
    }

    .legend li {
        display: inline-flex;
        align-items: center;
        gap: 0.25rem;
    }

    .swatch {
        width: 0.55rem;
        height: 0.55rem;
        border-radius: 999px;
    }

    .resemblance {
        flex: 1;
        min-height: 0;
        display: grid;
        grid-template-columns: minmax(0, 1fr) 13rem;
        gap: 0.75rem;
    }

    .map-body {
        position: relative;
        min-height: 0;
    }

    .forming {
        position: absolute;
        left: 0.5rem;
        top: 0.25rem;
        padding: 0.1rem 0.5rem;
        border-radius: 999px;
        background: hsl(var(--card) / 0.85);
        font-size: 0.72rem;
        color: hsl(var(--muted-foreground));
        pointer-events: none;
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
