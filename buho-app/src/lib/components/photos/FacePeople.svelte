<script lang="ts">
    import type { FaceGroup, PersonSummary } from '#lib/data/queries/photosQueries.ts';
    import FaceAvatar from './FaceAvatar.svelte';

    /**
     * Whose faces to run through: every face there is, the faces Photos met
     * only once, and the people it met most, one chip each on a single line —
     * every one of them a click away under "All people".
     */
    interface Props {
        people: PersonSummary[];
        /** Someone reached from a photo who is not among `people`. */
        extra: PersonSummary | null;
        /** Faces in all, and those met only once. */
        allFaces: number;
        seenOnce: number;
        group: FaceGroup | null;
        onPick: (group: FaceGroup) => void;
    }

    let { people, extra, allFaces, seenOnce, group, onPick }: Props = $props();

    let open = $state(false);
    let panel = $state<HTMLDivElement>();
    const selectedKey = $derived(group && 'personKey' in group ? group.personKey : null);
    const once = $derived(!!group && 'seenOnce' in group);
    const everyone = $derived(!!group && 'everyone' in group);
    const listed = $derived(extra ? [extra, ...people] : people);

    function pick(next: FaceGroup) {
        open = false;
        onPick(next);
    }

    function outside(event: PointerEvent) {
        if (open && panel && !panel.contains(event.target as Node)) open = false;
    }
</script>

<svelte:window
    onpointerdown={outside}
    onkeydown={(event) => {
        if (event.key === 'Escape') open = false;
    }}
/>

<div class="people" bind:this={panel}>
    <div class="row" role="group" aria-label="Whose faces">
        <button
            type="button"
            class="chip once"
            class:on={everyone}
            title="Every face Photos found, whoever it is"
            onclick={() => pick({ everyone: true })}
        >
            <span class="ghost all" aria-hidden="true">∗</span>
            All faces <span class="n">{allFaces.toLocaleString()}</span>
        </button>
        {#if seenOnce > 0}
            <button
                type="button"
                class="chip once"
                class:on={once}
                title="Every face Photos met only once: passers-by, a waiter, a crowd"
                onclick={() => pick({ seenOnce: true })}
            >
                <span class="ghost" aria-hidden="true">1×</span>
                Seen once <span class="n">{seenOnce.toLocaleString()}</span>
            </button>
        {/if}
        {#each listed as person (person.personKey)}
            <button
                type="button"
                class="chip"
                class:on={selectedKey === person.personKey}
                onclick={() => pick({ personKey: person.personKey })}
            >
                <FaceAvatar name={person.name} face={person.face} size={24} />
                <span class:unnamed={!person.name}>{person.name ?? 'Not named'}</span>
                <span class="n">{person.faces.toLocaleString()}</span>
            </button>
        {/each}
    </div>
    <button
        type="button"
        class="everyone"
        class:on={open}
        aria-expanded={open}
        onclick={() => (open = !open)}
    >
        All people · {people.length.toLocaleString()}
    </button>

    {#if open}
        <div class="all" role="dialog" aria-label="All people">
            {#each people as person (person.personKey)}
                <button
                    type="button"
                    class="cell"
                    class:on={selectedKey === person.personKey}
                    title="{person.name ?? 'Not named'} · {person.faces.toLocaleString()} faces"
                    onclick={() => pick({ personKey: person.personKey })}
                >
                    <FaceAvatar name={person.name} face={person.face} size={40} />
                    <span class="name" class:unnamed={!person.name}>
                        {person.name?.split(/\s+/)[0] ?? person.faces.toLocaleString()}
                    </span>
                </button>
            {/each}
        </div>
    {/if}
</div>

<style>
    .people {
        position: relative;
        display: flex;
        align-items: center;
        gap: 0.5rem;
        min-width: 0;
    }

    .row {
        flex: 1;
        min-width: 0;
        display: flex;
        flex-wrap: wrap;
        gap: 0.35rem;
        height: 2rem;
        overflow: hidden;
        padding: 0.15rem 0.1rem;
    }

    .chip,
    .everyone {
        flex: none;
        display: inline-flex;
        align-items: center;
        gap: 0.35rem;
        height: 1.75rem;
        padding: 0 0.6rem 0 0.2rem;
        border-radius: 999px;
        border: 1px solid hsl(var(--border));
        background: hsl(var(--card));
        font-size: 0.75rem;
        white-space: nowrap;
        cursor: pointer;
        transition:
            border-color 120ms,
            background 120ms;
    }

    .chip:hover,
    .everyone:hover {
        border-color: var(--module-peak);
    }

    .chip.on,
    .everyone.on {
        border-color: var(--module-peak);
        background: var(--module-soft);
        color: var(--module-accent);
        font-weight: 600;
    }

    .everyone {
        padding: 0 0.75rem;
    }

    .once .ghost {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 24px;
        height: 24px;
        border-radius: 999px;
        border: 1.5px dashed var(--module-fill);
        font-size: 0.62rem;
        font-weight: 700;
        color: var(--module-accent);
    }

    .once .ghost.all {
        border-style: solid;
        font-size: 0.85rem;
    }

    .unnamed {
        color: hsl(var(--muted-foreground));
    }

    .n {
        font-size: 0.68rem;
        color: hsl(var(--muted-foreground));
        font-variant-numeric: tabular-nums;
        font-weight: 400;
    }

    .all {
        position: absolute;
        z-index: 40;
        top: calc(100% + 0.4rem);
        left: 0;
        right: 0;
        max-height: min(70vh, 34rem);
        overflow: auto;
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(4.25rem, 1fr));
        gap: 0.4rem;
        padding: 0.75rem;
        border: 1px solid hsl(var(--border));
        border-radius: var(--radius-lg);
        background: hsl(var(--popover));
        box-shadow: 0 12px 32px hsl(0 0% 0% / 0.18);
    }

    .cell {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 0.2rem;
        padding: 0.3rem 0.1rem;
        border: 0;
        border-radius: var(--radius-md);
        background: none;
        font-size: 0.68rem;
        cursor: pointer;
    }

    .cell:hover {
        background: var(--module-soft);
    }

    .cell.on {
        background: var(--module-soft);
        color: var(--module-accent);
        font-weight: 600;
    }

    .cell .name {
        max-width: 100%;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }
</style>
