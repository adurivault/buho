<script lang="ts">
    import Shuffle from '@lucide/svelte/icons/shuffle';
    import type { FaceCard } from '#lib/data/queries/photosGuideQueries.ts';
    import { faceListing } from '#lib/visualizations/photosGuide.ts';
    import JsonListing from '../../guide/JsonListing.svelte';
    import FaceAvatar from '../FaceAvatar.svelte';

    /**
     * One face the app found: cut out of its picture, with its row of
     * `ZDETECTEDFACE` beside it — where the face is, then every guess the app
     * stored about the person, each code with its word where one is known.
     */
    interface Props {
        face: FaceCard;
        /** Asks for another face, at random. */
        onAnother?: () => void;
        busy?: boolean;
    }

    let { face, onAnother, busy = false }: Props = $props();

    const lines = $derived(faceListing(face));
    const spot = $derived({
        asset: face.asset,
        centerX: face.centerX,
        centerY: face.centerY,
        size: face.size,
    });
</script>

{#snippet count(n: number, one: string, many: string)}
    <data class="guide-value" value={n}>{n.toLocaleString()}</data>
    {n === 1 ? one : many}
{/snippet}

<div class="face-card">
    <div class="who">
        <FaceAvatar name={face.person} face={spot} size={132} />
        <div class="info">
            <p class="person">
                {#if face.person}
                    Grouped under <span class="guide-value">{face.person}</span>
                {:else if face.personKey}
                    Grouped under a person with no name
                {:else}
                    Not grouped under anyone yet
                {/if}
            </p>
            {#if face.personKey && face.personFaces > 1}
                <p class="spread">
                    Across this person's {@render count(face.personFaces, 'face', 'faces')}, the app
                    guessed {@render count(face.personAges, 'age group', 'age groups')} and
                    {@render count(face.personGenders, 'gender', 'genders')}.
                </p>
            {/if}
            {#if onAnother}
                <button type="button" class="another" onclick={onAnother} disabled={busy}>
                    <Shuffle size={14} strokeWidth={1.75} aria-hidden="true" />
                    Another face
                </button>
            {/if}
        </div>
    </div>
    <JsonListing {lines} syntax="sqlite" label="This face, as the database stores it" />
</div>

<style>
    .face-card {
        display: flex;
        flex-direction: column;
        gap: 0.75rem;
    }

    .who {
        display: flex;
        align-items: center;
        gap: 1.1rem;
    }

    .info {
        display: flex;
        flex-direction: column;
        align-items: flex-start;
        gap: 0.4rem;
        max-width: 26rem;
    }

    .person,
    .spread {
        margin: 0;
        font-size: var(--text-small);
        line-height: 1.45;
        color: hsl(var(--muted-foreground));
    }

    .person {
        font-size: var(--text-body);
    }

    .another {
        display: inline-flex;
        align-items: center;
        gap: 0.35rem;
        margin-top: 0.2rem;
        padding: 0.3rem 0.75rem;
        border: 1px solid hsl(var(--border-strong));
        border-radius: var(--radius-pill);
        background: hsl(var(--background));
        font-size: var(--text-small);
        color: hsl(var(--foreground));
        cursor: pointer;
    }

    .another:hover:not(:disabled) {
        border-color: var(--module-accent);
    }

    .another:disabled {
        cursor: progress;
        opacity: 0.6;
    }
</style>
