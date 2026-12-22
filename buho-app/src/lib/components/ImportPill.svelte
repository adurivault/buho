<script lang="ts">
    import { dataStore } from '#lib/stores/dataStore.svelte.ts';
    import type { DataModule } from '#lib/data/modules.ts';
    import StatusPill from '#lib/components/StatusPill.svelte';
    import ImportDialog from '#lib/components/ImportDialog.svelte';
    import { trackEvent } from '#lib/analytics.ts';
    import { deviceStore } from '#lib/stores/deviceStore.svelte.ts';

    /**
     * The status pill of a module's page. What is loaded is read off the
     * inventory: any drop can fill any module, so "what's in here" is the same
     * question on every page — which exports contributed, and how much.
     */
    interface Props {
        module: DataModule;
    }

    let { module }: Props = $props();

    let dialogOpen = $state(false);

    /** "Google Timeline · 128 610 — Garmin Connect · 412 907" */
    const summary = $derived(
        dataStore.inventory
            .flatMap((source) =>
                source.holdings
                    .filter((holding) => holding.module === module.id)
                    .map((holding) => `${source.label} · ${holding.rows.toLocaleString()}`)
            )
            .join(' — ')
    );

    function openDialog() {
        trackEvent('import-open', { module: module.id });
        dialogOpen = true;
    }

    async function loadSample() {
        const { loadDemo } = await import('#lib/demo/load.ts');
        await loadDemo(module.id);
    }
</script>

<ImportDialog bind:open={dialogOpen} onClose={() => (dialogOpen = false)} focus={module.id} />

<StatusPill
    demo={dataStore.isSample(module.id)
        ? {
              title: `Clear the demo data and leave ${module.label.toLowerCase()} empty`,
              clear: () => dataStore.clearDemo(module.id),
          }
        : null}
    loaded={dataStore.loaded[module.id] ? { text: summary || 'Your data', title: summary } : null}
    onAdd={openDialog}
>
    {#snippet empty()}
        <!-- Only on a phone. On a computer an empty module's page is its
             welcome, which holds the drop zone and the sample, so the header
             would say the same thing twice; a phone gets the explorer's poster
             instead, which has no import of its own. -->
        {#if deviceStore.showcase}
            <button class="btn primary" type="button" onclick={openDialog}>
                Import <span class="long">my {module.label.toLowerCase()}</span>
            </button>
            {#if module.hasDemo}
                <!-- Offered, never loaded unasked: invented data has to be known as such. -->
                <button class="btn" type="button" onclick={loadSample}> Load demo data </button>
            {/if}
        {/if}
    {/snippet}
</StatusPill>
