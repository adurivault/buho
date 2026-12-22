<script lang="ts">
    import ImportStatus from '#lib/components/ImportStatus.svelte';

    /**
     * The import feedback, on the pages that ask for an import: how far a drop has got, and what it
     * turned out to hold.
     */
    let { children } = $props();
</script>

<div class="sources-shell">
    <ImportStatus />

    <div class="sources-content">
        {@render children()}
    </div>
</div>

<style>
    .sources-shell {
        display: flex;
        flex-direction: column;
        height: 100%;
    }

    .sources-content {
        flex: 1;
        min-height: 0;
        overflow-y: auto;
    }
</style>
