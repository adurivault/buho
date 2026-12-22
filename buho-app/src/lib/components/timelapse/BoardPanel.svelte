<script lang="ts">
    /** A tile of the timelapse's dashboard: its name, what the reader can set on it, its chart. */
    import type { Snippet } from 'svelte';
    import type { ModuleId } from '#lib/data/modules.ts';

    interface Props {
        title: string;
        /** What the chart shows, for the reader who wonders. */
        note?: string;
        module?: ModuleId;
        /** How wide it is beside the others of its row. */
        weight?: number;
        tools?: Snippet;
        children: Snippet;
    }

    let { title, note, module, weight = 1, tools, children }: Props = $props();
</script>

<section class="panel" style:--weight={weight} data-module={module} aria-label={title}>
    <header>
        <h2 title={note}>{title}</h2>
        {@render tools?.()}
    </header>
    <div class="body">{@render children()}</div>
</section>

<style>
    .panel {
        flex: var(--weight) 1 0;
        min-width: 0;
        min-height: 0;
        box-sizing: border-box;
        display: flex;
        flex-direction: column;
        gap: 6px;
        padding: 9px 12px 10px;
        border-radius: var(--radius-md);
        background: hsl(var(--card));
    }

    header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        min-height: 20px;
    }

    h2 {
        margin: 0;
        overflow: hidden;
        font-family: var(--font-sans);
        font-size: var(--text-small);
        font-weight: 600;
        line-height: 1.3;
        letter-spacing: 0;
        white-space: nowrap;
        text-overflow: ellipsis;
        color: hsl(var(--foreground));
    }

    .body {
        position: relative;
        flex: 1;
        min-height: 0;
        display: flex;
        flex-direction: column;
    }

    /* Too narrow for a row of tiles: they wrap, each with a height of its own. */
    @media (max-width: 1099px) {
        .panel {
            flex: 1 1 290px;
            height: 280px;
        }
    }
</style>
