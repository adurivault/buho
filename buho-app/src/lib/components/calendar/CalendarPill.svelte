<script lang="ts">
    import StatusPill from '#lib/components/StatusPill.svelte';
    import { dataStore } from '#lib/stores/dataStore.svelte.ts';
    import { DATA_MODULES } from '#lib/data/modules.ts';
    import { plural } from '#lib/utils/format.ts';

    /**
     * The status pill for every module at once: how many are loaded (which
     * exports fill them is in the tooltip, so the pill stays short however many
     * there are), or that what is on screen is the sample.
     */
    interface Props {
        onAdd: () => void;
    }

    let { onAdd }: Props = $props();

    const demoModules = $derived(DATA_MODULES.filter((module) => dataStore.isSample(module.id)));
    const loaded = $derived(DATA_MODULES.filter((module) => dataStore.loaded[module.id]).length);
    const sources = $derived(dataStore.inventory.map((source) => source.label).join(', '));

    async function clearDemo() {
        for (const module of demoModules) await dataStore.clearDemo(module.id);
    }
</script>

<StatusPill
    demo={demoModules.length > 0
        ? {
              title: `Clear the demo data: ${demoModules.map((m) => m.label.toLowerCase()).join(', ')}`,
              clear: clearDemo,
          }
        : null}
    loaded={loaded > 0
        ? { text: `${loaded} ${plural(loaded, 'module')}`, title: sources || undefined }
        : null}
    short
    {onAdd}
>
    {#snippet empty()}
        <button class="btn primary" type="button" onclick={onAdd}>
            Import <span class="long">my data</span>
        </button>
    {/snippet}
</StatusPill>
