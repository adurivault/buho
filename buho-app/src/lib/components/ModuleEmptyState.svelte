<script lang="ts">
    import DropZone from '#lib/components/DropZone.svelte';
    import ModuleFeeds from '#lib/components/ModuleFeeds.svelte';
    import Welcome from '#lib/components/Welcome.svelte';
    import { sourcesFilling } from '#lib/data/sources/catalog.ts';
    import type { DataModule } from '#lib/data/modules.ts';
    import { MODULE_SHOTS } from '#lib/shots.ts';

    /**
     * What a module shows before it holds anything: its welcome.
     *
     * It says what the module holds and the questions it answers, takes the
     * file where the visitor is looking, and names the exports that would fill
     * it. The heading names the
     * data rather than the absence of it: "No health loaded" described the
     * table, and every empty module read the same.
     *
     * The drop zone is the action. A button that opened a dialog hid the fact
     * that a file can simply be dropped, though the whole window already takes
     * one. The sample, where there is one, sits under it, one click away.
     *
     * It stays a short screen on purpose. Spelling the export procedure out
     * here was tried and was worse: arriving at a page of instructions, before
     * you know what the module even is, is more to read than anyone has a
     * reason to. Each export's chip links to its how-to instead.
     *
     * Beside it, the module's explorer as the demo draws it, so the page also
     * shows what the export becomes. The layout is {@link Welcome}'s, shared
     * with the calendar.
     */
    interface Props {
        module: DataModule;
        /** Once the sample is in, for a page with a better place to show it. */
        onSampleLoaded?: () => void;
    }

    let { module, onSampleLoaded }: Props = $props();

    let building = $state(false);

    /** The exports that fill this module, soonest first. */
    const sources = $derived(sourcesFilling(module.id));

    /**
     * The one export to go and ask for, when there is only one.
     *
     * With a single source the drop zone can name it, as {@link ModuleFeeds}
     * under it does with how long it takes.
     */
    const only = $derived(sources.length === 1 ? sources[0] : null);

    /** What the one source is called here: its export, or the library itself. */
    const onlyName = $derived(only ? (only.local?.name ?? `${only.label} export`) : null);
    const dropTitle = $derived(onlyName ? `Drop your ${onlyName} here` : 'Drop your export here');
    const pickTitle = $derived(onlyName ? `Pick your ${onlyName}` : 'Pick your export');
    const hint = $derived(
        only
            ? (only.local?.where ?? 'The .zip as it arrives, or the unzipped folder.')
            : 'A .zip, a folder or loose files. Buho works out which export it is.'
    );

    /**
     * The generator is behind a dynamic import, so the invented data and its
     * vocabulary never reach anyone who came with an export of their own.
     */
    async function loadSample() {
        building = true;
        try {
            const { loadDemo } = await import('#lib/demo/load.ts');
            await loadDemo(module.id);
            onSampleLoaded?.();
        } finally {
            building = false;
        }
    }
</script>

<Welcome
    subject={module.heading.subject}
    rest={module.heading.rest}
    summary={module.blurb}
    questions={module.questions}
    preview={MODULE_SHOTS[module.id]}
    previewName="{module.label} explorer"
    demo={module.hasDemo ? { onLoad: loadSample, building } : undefined}
>
    {#snippet zone()}
        <DropZone surface="module" expected={only?.id} title={dropTitle} {pickTitle} {hint} />
    {/snippet}

    {#snippet feeds()}
        <ModuleFeeds {sources} />
    {/snippet}
</Welcome>
