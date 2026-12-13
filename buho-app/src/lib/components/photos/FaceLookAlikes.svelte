<script lang="ts">
    import type { PrintedFace } from '#lib/data/queries/photosQueries.ts';
    import type { LookAlike, Twins } from '#lib/photos/lookAlikes.ts';
    import FaceAvatar from './FaceAvatar.svelte';

    /**
     * Who looks most like the person picked, as their faceprints have it —
     * each with the two faces most alike, side by side — and the stranger who
     * does; for everyone at once, the library's most alike pairs of people.
     */
    interface Props {
        /** The person picked, or null for a group of many people. */
        name: string | null;
        lookAlikes: LookAlike[];
        stranger: { face: PrintedFace; similarity: number } | null;
        twins: Twins[];
        onPick: (face: PrintedFace) => void;
    }

    let { name, lookAlikes, stranger, twins, onPick }: Props = $props();

    const spot = (face: PrintedFace) => ({
        asset: face.asset,
        centerX: face.centerX,
        centerY: face.centerY,
        size: face.size,
    });
    const first = (text: string | null) => text?.split(/\s+/)[0] ?? 'Not named';
    /** Similarity as a bar: what two faces of one person typically reach is the full bar. */
    const bar = (similarity: number) =>
        `${Math.round(Math.max(0, Math.min(1, similarity)) * 100)}%`;
</script>

<div class="alikes">
    {#if lookAlikes.length}
        <h4>{first(name)} looks most like</h4>
        <ul>
            {#each lookAlikes as alike (alike.person.personKey)}
                <li>
                    <button
                        type="button"
                        title="Run through {alike.person.name ??
                            'their'} faces, from the one most like {first(name)}"
                        onclick={() => onPick(alike.theirs)}
                    >
                        <span class="pair">
                            <FaceAvatar {name} face={spot(alike.mine)} size={34} />
                            <FaceAvatar
                                name={alike.person.name}
                                face={spot(alike.theirs)}
                                size={34}
                            />
                        </span>
                        <span class="who">
                            <span class:unnamed={!alike.person.name}>
                                {alike.person.name ?? 'Not named'}
                            </span>
                            <span class="bar">
                                <span style:width={bar(alike.similarity)}></span>
                            </span>
                        </span>
                    </button>
                </li>
            {/each}
        </ul>
        {#if stranger}
            <h4>A stranger who looks like {first(name)}</h4>
            <button
                type="button"
                class="stranger"
                title="Show this face among the faces seen once"
                onclick={() => onPick(stranger!.face)}
            >
                <FaceAvatar name={null} face={spot(stranger.face)} size={44} />
                <span class="bar wide"><span style:width={bar(stranger.similarity)}></span></span>
            </button>
        {/if}
    {:else if twins.length}
        <h4>The most alike pairs</h4>
        <ul>
            {#each twins as twin (`${twin.a.personKey}-${twin.b.personKey}`)}
                <li>
                    <button
                        type="button"
                        title="Run through {twin.a.name ?? 'their'} faces"
                        onclick={() => onPick(twin.faceA)}
                    >
                        <span class="pair">
                            <FaceAvatar name={twin.a.name} face={spot(twin.faceA)} size={34} />
                            <FaceAvatar name={twin.b.name} face={spot(twin.faceB)} size={34} />
                        </span>
                        <span class="who">
                            <span>{first(twin.a.name)} & {first(twin.b.name)}</span>
                            <span class="bar">
                                <span style:width={bar(twin.similarity)}></span>
                            </span>
                        </span>
                    </button>
                </li>
            {/each}
        </ul>
    {:else}
        <p class="none">Not enough faces with a faceprint to compare.</p>
    {/if}
</div>

<style>
    .alikes {
        display: flex;
        flex-direction: column;
        gap: 0.4rem;
        min-height: 0;
        overflow: hidden;
    }

    h4 {
        margin: 0.2rem 0 0;
        font-size: 0.68rem;
        font-weight: 600;
        letter-spacing: 0.05em;
        text-transform: uppercase;
        color: hsl(var(--muted-foreground));
    }

    ul {
        margin: 0;
        padding: 0;
        list-style: none;
        display: flex;
        flex-direction: column;
        gap: 0.3rem;
    }

    button {
        width: 100%;
        display: flex;
        align-items: center;
        gap: 0.5rem;
        padding: 0.25rem;
        border: 1px solid transparent;
        border-radius: var(--radius-md);
        background: none;
        text-align: left;
        cursor: pointer;
    }

    button:hover {
        border-color: var(--module-peak);
        background: var(--module-soft);
    }

    .pair {
        flex: none;
        display: flex;
    }

    .pair :global(.avatar + .avatar) {
        margin-left: -6px;
        box-shadow: 0 0 0 2px hsl(var(--card));
    }

    .who {
        min-width: 0;
        flex: 1;
        display: flex;
        flex-direction: column;
        gap: 0.2rem;
        font-size: 0.75rem;
        font-weight: 600;
    }

    .who > span:first-child {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }

    .unnamed {
        color: hsl(var(--muted-foreground));
        font-weight: 400;
    }

    .bar {
        height: 4px;
        border-radius: 2px;
        background: hsl(var(--muted));
        overflow: hidden;
    }

    .bar > span {
        display: block;
        height: 100%;
        background: var(--module-peak);
    }

    .bar.wide {
        flex: 1;
    }

    .none {
        margin: 0;
        font-size: 0.75rem;
        color: hsl(var(--muted-foreground));
    }
</style>
