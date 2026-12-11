<script lang="ts">
    import type { GuessTally, PersonSummary } from '#lib/data/queries/photosQueries.ts';
    import { categoricalColor } from '#lib/utils/dimensionColors.ts';
    import FaceAvatar from './FaceAvatar.svelte';
    import { codeLabel, codeText } from '#lib/photos/faces.ts';
    import type { FaceAttributeId } from '#lib/types/photos.ts';

    /**
     * Photos' guess about each person, face by face: one bar per person, cut
     * by the codes Photos stored for their faces. A bar of one colour is a
     * guess Photos holds to; several colours on one person is Photos
     * contradicting itself about them.
     */
    interface Props {
        tallies: GuessTally[];
        /** Which guess the codes are, to say them in words where known. */
        attribute: FaceAttributeId;
        people: PersonSummary[];
        selected: string | null;
        onSelect: (personKey: string) => void;
    }

    let { tallies, people, attribute, selected, onSelect }: Props = $props();

    const codes = $derived(
        [...new Set(tallies.flatMap((t) => [...t.codes.keys()]))].sort(
            (a, b) => Number(a) - Number(b)
        )
    );
    const color = (code: string) => categoricalColor(codes.indexOf(code));
    const faceOf = (key: string) => people.find((p) => p.personKey === key)?.face ?? null;
</script>

<ul class="legend" aria-label="What Photos guessed">
    {#each codes as code (code)}
        <li>
            <span class="swatch" style:background={color(code)}></span>{codeText(attribute, code)}
            {#if codeLabel(attribute, code)}<span class="code">{code}</span>{/if}
        </li>
    {/each}
</ul>

<ul class="rows">
    {#each tallies as tally (tally.personKey)}
        <li>
            <button
                type="button"
                class="row"
                class:selected={selected === tally.personKey}
                onclick={() => onSelect(tally.personKey)}
            >
                <FaceAvatar name={tally.name} face={faceOf(tally.personKey)} size={28} />
                <span class="name" class:unnamed={!tally.name}>{tally.name ?? 'Not named'}</span>
                <span class="bar">
                    {#each codes as code (code)}
                        {@const n = tally.codes.get(code) ?? 0}
                        {#if n > 0}
                            <span
                                class="seg"
                                style:width="{(n / tally.faces) * 100}%"
                                style:background={color(code)}
                                title="{codeText(
                                    attribute,
                                    code
                                )} · {n.toLocaleString()} of {tally.faces.toLocaleString()} faces"
                            ></span>
                        {/if}
                    {/each}
                </span>
                <span class="faces">{tally.faces.toLocaleString()}</span>
            </button>
        </li>
    {/each}
</ul>

<style>
    .legend {
        display: flex;
        flex-wrap: wrap;
        gap: 0.35rem 0.9rem;
        font-size: 0.75rem;
        margin-bottom: 0.5rem;
    }

    .legend li {
        display: flex;
        align-items: center;
        gap: 0.35rem;
    }

    .code {
        font-family: var(--font-mono, ui-monospace, monospace);
        font-size: 0.6875rem;
        color: hsl(var(--muted-foreground));
    }

    .swatch {
        width: 10px;
        height: 10px;
        border-radius: 2px;
    }

    .rows {
        display: flex;
        flex-direction: column;
        gap: 2px;
    }

    .row {
        width: 100%;
        display: grid;
        grid-template-columns: auto 10rem minmax(0, 1fr) 3.5rem;
        align-items: center;
        gap: 0.6rem;
        padding: 0.2rem 0.35rem;
        border-radius: var(--radius-md, 6px);
        text-align: left;
        font-size: 0.8125rem;
    }

    .row:hover,
    .row.selected {
        background: var(--module-soft);
    }

    .name.unnamed {
        font-style: italic;
        color: hsl(var(--muted-foreground));
    }

    .name {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }

    .bar {
        display: flex;
        height: 12px;
        border-radius: 3px;
        overflow: hidden;
        background: hsl(var(--muted));
    }

    .seg {
        height: 100%;
    }

    .faces {
        text-align: right;
        font-variant-numeric: tabular-nums;
        font-size: 0.75rem;
        color: hsl(var(--muted-foreground));
    }
</style>
