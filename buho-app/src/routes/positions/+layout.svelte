<script lang="ts">
    import ModuleShell from '#lib/components/ModuleShell.svelte';

    let { children } = $props();
</script>

<ModuleShell id="positions" {children} />
