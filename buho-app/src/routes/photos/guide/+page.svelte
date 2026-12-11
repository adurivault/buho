<script lang="ts">
    import { dataStore } from '#lib/stores/dataStore.svelte.ts';
    import { moduleById } from '#lib/data/modules.ts';
    import {
        getFaceGuesses,
        getGuessedAttributes,
        getGuessesOverTime,
        getLibraryFacts,
        getPeople,
        type GuessPoint,
        type GuessTally,
        type LibraryFacts,
        type PersonSummary,
    } from '#lib/data/queries/photosQueries.ts';
    import type { FaceAttributeId } from '#lib/types/photos.ts';
    import { ATTRIBUTE_LABELS } from '#lib/photos/faces.ts';
    import { storedPhotos } from '#lib/photos/scores.ts';
    import GuidePage from '#lib/components/guide/GuidePage.svelte';
    import GuideSection from '#lib/components/guide/GuideSection.svelte';
    import ModuleEmptyState from '#lib/components/ModuleEmptyState.svelte';
    import GuessBars from '#lib/components/photos/GuessBars.svelte';
    import GuessTimeline from '#lib/components/photos/GuessTimeline.svelte';

    /**
     * What a Photos library knows and Photos never shows: the devices behind
     * the pictures, the apps that added them, and what Photos guessed about
     * every face. Counts and Apple's own guesses — nothing read into them.
     */

    const module = moduleById('photos');
    const dbReady = $derived(dataStore.loaded.photos && !dataStore.isLoading);
    const stored = $derived(storedPhotos(dataStore.inventory));

    let facts = $state<LibraryFacts | null>(null);
    let people = $state.raw<PersonSummary[]>([]);
    let attributes = $state.raw<FaceAttributeId[]>([]);
    let attribute = $state<FaceAttributeId | null>(null);
    let tallies = $state.raw<GuessTally[]>([]);
    let person = $state<string | null>(null);
    let overTime = $state.raw<GuessPoint[]>([]);

    let readFor = -1;
    $effect(() => {
        const rows = stored;
        if (!dbReady) {
            readFor = -1;
            return;
        }
        if (readFor === rows) return;
        readFor = rows;
        void (async () => {
            const [f, p, a] = await Promise.all([
                getLibraryFacts(),
                getPeople(),
                getGuessedAttributes(),
            ]);
            facts = f;
            people = p;
            attributes = a;
            // Age first: the guess whose drift through the years can be seen.
            attribute = a.includes('age') ? 'age' : (a[0] ?? null);
        })();
    });

    $effect(() => {
        const id = attribute;
        if (!dbReady || !id) {
            tallies = [];
            return;
        }
        void getFaceGuesses(id).then((rows) => {
            tallies = rows;
            if (!rows.some((row) => row.personKey === person)) person = rows[0]?.personKey ?? null;
        });
    });

    $effect(() => {
        const key = person;
        const id = attribute;
        if (!dbReady || !key || !id) {
            overTime = [];
            return;
        }
        void getGuessesOverTime(key, id).then((rows) => (overTime = rows));
    });

    const codes = $derived(
        [...new Set(tallies.flatMap((t) => [...t.codes.keys()]))].sort(
            (a, b) => Number(a) - Number(b)
        )
    );
    const personTally = $derived(tallies.find((t) => t.personKey === person) ?? null);
    const personName = $derived(personTally?.name ?? null);

    const fmtDay = (day: string | null) =>
        day
            ? new Date(`${day}T00:00:00`).toLocaleDateString(undefined, {
                  month: 'long',
                  year: 'numeric',
              })
            : '';
    const share = (part: number, whole: number) =>
        whole > 0 ? `${Math.round((part / whole) * 100).toLocaleString()}%` : '0%';
</script>

<GuidePage>
    {#if !dbReady}
        <ModuleEmptyState {module} />
    {:else if !facts}
        <p class="empty" role="status">Reading the library…</p>
    {:else}
        <GuideSection
            id="photos-numbers"
            title="The library in numbers"
            hint="Everything the library shows, as Photos counts it: no trash, no shared albums, nothing from the Hidden album, and a burst counted once, as the frame it keeps."
        >
            <div class="facts">
                <p>
                    <strong>{facts.photos.toLocaleString()}</strong> photos and
                    <strong>{facts.videos.toLocaleString()}</strong> videos, from {fmtDay(
                        facts.firstDay
                    )} to {fmtDay(facts.lastDay)}.
                </p>
                <p>
                    <strong>{facts.screenshots.toLocaleString()}</strong> of them are screenshots,
                    <strong>{facts.selfies.toLocaleString()}</strong> selfies.
                </p>
                {#if facts.bursts > 0}
                    <p>
                        <strong>{facts.bursts.toLocaleString()}</strong> bursts, shot in
                        <strong>{facts.burstFrames.toLocaleString()}</strong> frames: Photos shows one
                        frame of each and keeps the rest out of sight.
                    </p>
                {/if}
                <p>
                    <strong>{share(facts.edited, facts.photos + facts.videos)}</strong> edited and
                    <strong>{facts.favorites.toLocaleString()}</strong> favourites.
                </p>
            </div>
        </GuideSection>

        {#if attributes.length && attribute}
            <GuideSection
                id="photos-guesses"
                title="What Photos guesses about the people in your photos"
                hint="For every face it detects, Photos stores guesses it shows nowhere: an age, a gender and more, each as a number Apple never explains. Where the number has a word, it comes from forensic work on Photos or from libraries themselves; the others stay numbers. Photos guesses face by face, so the same person gets one guess per photo — several colours on one person is Photos contradicting itself. You know who is who: the mistakes are yours to spot."
            >
                <div class="attributes" role="group" aria-label="Guess">
                    {#each attributes as id (id)}
                        <button
                            type="button"
                            class:active={attribute === id}
                            onclick={() => (attribute = id)}
                        >
                            {ATTRIBUTE_LABELS[id]}
                        </button>
                    {/each}
                </div>
                <GuessBars
                    {tallies}
                    {people}
                    {attribute}
                    selected={person}
                    onSelect={(key) => (person = key)}
                />
                {#if overTime.length}
                    <h3 class="sub">
                        {ATTRIBUTE_LABELS[attribute]}, as guessed for {personName ?? 'this person'},
                        photo by photo
                    </h3>
                    <GuessTimeline points={overTime} {codes} {attribute} name={personName} />
                {/if}
            </GuideSection>
        {/if}
    {/if}
</GuidePage>

<style>
    .empty {
        color: hsl(var(--muted-foreground));
    }

    .facts {
        display: flex;
        flex-direction: column;
        gap: 0.5rem;
        font-size: 1rem;
        line-height: 1.5;
    }

    .facts strong {
        color: var(--module-accent);
        font-variant-numeric: tabular-nums;
    }

    .attributes {
        display: flex;
        flex-wrap: wrap;
        gap: 0.35rem;
        margin-bottom: 0.75rem;
    }

    .attributes button {
        padding: 0.25rem 0.65rem;
        border: 1px solid hsl(var(--border));
        border-radius: 999px;
        font-size: 0.75rem;
    }

    .attributes button.active {
        background: var(--module-soft);
        border-color: var(--module-accent);
        color: var(--module-accent);
        font-weight: 600;
    }

    .sub {
        margin-top: 1.25rem;
        margin-bottom: 0.5rem;
        font-size: 0.875rem;
        font-weight: 600;
    }
</style>
