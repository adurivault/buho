<script lang="ts">
    import { onDestroy } from 'svelte';
    import { goto } from '$app/navigation';
    import CirclePlay from '@lucide/svelte/icons/circle-play';
    import { resolvePage } from '#lib/paths.ts';
    import Icon from '#lib/components/Icon.svelte';
    import DropZone from '#lib/components/DropZone.svelte';
    import Shot from '#lib/components/Shot.svelte';
    import { warmUpDuckDB } from '#lib/data/db/index.ts';
    import { DATA_MODULES, moduleById } from '#lib/data/modules.ts';
    import { MODULE_SHOTS } from '#lib/shots.ts';
    import { dataStore } from '#lib/stores/dataStore.svelte.ts';

    /**
     * The door: the top of the home page.
     *
     * It has been wrong in several directions. It opened on the picker — every
     * service and every waiting time, a worse copy of /sources standing where
     * an explanation should have been. It over-corrected into prose. It
     * settled on one neutral **Start**, which led straight into a decision
     * nobody arriving here is equipped to make. Then on two cards, WhatsApp and
     * "another service", the second of which only led back to that decision.
     *
     * So there are two actions, for the two people who arrive. Whoever is only
     * curious has no file, and gets the sample first: one click to a full
     * Explorer, Listening's, the one the headline is about. Whoever has a file
     * gets the drop zone every page that asks for one shows, under a line
     * saying what an export is, since the word means nothing until then.
     *
     * Under it, for anyone convinced but without a file, the way to the list of
     * services, and WhatsApp by name: the only export that exists in two
     * minutes. The headline says Spotify, so WhatsApp cannot be the only door.
     *
     * Beside them, the modules, each as a whole explorer page drawn from
     * the demo, opening its own page. They answer "what does it make of my
     * file" by showing it. Two to a row, sized by the window's height so that
     * three rows fit the first screen.
     */
    interface Props {
        /** To the list of services. */
        onBrowse: () => void;
        /** Straight to the WhatsApp how-to, skipping the picker entirely. */
        onQuickStart: () => void;
    }

    let { onBrowse, onQuickStart }: Props = $props();

    const sample = moduleById('listening');

    let building = $state(false);
    /** Whether the visitor is still here once the sample is built. */
    let here = true;
    onDestroy(() => (here = false));

    /**
     * Opens the Explorer on the sample, building it unless it is there already.
     * The generator is behind a dynamic import, as in {@link ModuleEmptyState}:
     * whoever drops a file never downloads it.
     */
    async function tryDemo() {
        building = true;
        try {
            if (!dataStore.loaded[sample.id]) {
                const { loadDemo } = await import('#lib/demo/load.ts');
                await loadDemo(sample.id);
            }
        } finally {
            building = false;
        }
        // Not when it failed, which the page says, nor over a page opened meanwhile.
        if (!here || !dataStore.loaded[sample.id]) return;
        // eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved by `resolvePage`
        await goto(resolvePage(sample.explorer));
    }
</script>

<div class="intro">
    <div class="pitch">
        <h1>Spotify Wrapped on steroids.</h1>
        <!-- One line each: the break is placed rather than left to the wrap. -->
        <p class="tagline">
            <span class="line">For Spotify, but also Google, WhatsApp, Strava, Garmin…</span>
            <span class="line">Open the data they keep on you, and poke around.</span>
        </p>

        <!-- Reaching for it starts the engine, as on the drop zone. -->
        <button
            class="demo"
            type="button"
            onclick={tryDemo}
            onpointerenter={warmUpDuckDB}
            onfocus={warmUpDuckDB}
            disabled={building || dataStore.isLoading}
        >
            <CirclePlay size={18} strokeWidth={1.75} aria-hidden="true" />
            {building ? 'Building the sample…' : 'Try it with demo data'}
        </button>

        <p class="own">
            Or open your own export: the copy of your data a service gives you when you ask for it.
        </p>
        <div class="drop">
            <DropZone
                surface="onboarding"
                hint="A .zip, a folder or loose files, from any service Buho reads."
            />
        </div>
        <p class="safe">Read in your browser, never uploaded.</p>
        <p class="quick">
            No export yet?
            <button type="button" onclick={() => onBrowse()}>Pick a service</button> to see how to
            get one. The fastest is
            <button type="button" onclick={() => onQuickStart()}>WhatsApp</button>, about two
            minutes from the phone app.
        </p>
    </div>

    <ul class="tiles">
        <!-- A tile is the module's explorer as the demo draws it. -->
        {#each DATA_MODULES as module (module.id)}
            <li>
                <a class="tile" data-module={module.id} href={resolvePage(module.href)}>
                    <span class="picture">
                        <Shot shot={MODULE_SHOTS[module.id].page} />
                    </span>
                    <span class="name">
                        <Icon name={module.icon} size={15} />
                        {module.label}
                    </span>
                </a>
            </li>
        {/each}
    </ul>
</div>

<style>
    /* The headline and the drop zone on the left, the modules on the right.
       Three rows of tiles fit the window's height: the window less the page's
       padding, its brand line and the two gaps between rows, shared by three
       tiles, each a caption under a picture of the page's own proportions. The
       fourth row starts under the fold. */
    .intro {
        --rows-height: calc(100dvh - 3 * var(--gap-y, 2rem) - 1.75rem);
        --tile-height: calc((var(--rows-height) - 2.5rem) / 3);
        --tile-width: calc((var(--tile-height) - var(--caption)) * 1224 / 800);
        --caption: 2.5rem;
        display: grid;
        grid-template-columns: minmax(20rem, 1fr) minmax(0, calc(2 * var(--tile-width) + 1.25rem));
        gap: clamp(2rem, 4vw, 3.5rem);
    }

    /* In the middle of the rows the window shows, not of all of them. */
    .pitch {
        display: flex;
        flex-direction: column;
        justify-content: center;
        align-self: start;
        max-width: 30rem;
        min-height: var(--rows-height);
    }

    h1 {
        margin: 0;
        font-size: clamp(1.9rem, 4vw, 2.75rem);
        line-height: 1.08;
        text-wrap: balance;
    }

    .tagline {
        margin: 1rem 0 0;
        font-size: var(--text-lede);
        line-height: 1.5;
        color: hsl(var(--muted-foreground));
    }

    .line {
        display: block;
        text-wrap: balance;
    }

    .demo {
        display: inline-flex;
        align-items: center;
        align-self: flex-start;
        gap: 0.5rem;
        margin-top: clamp(1rem, 3vh, 1.5rem);
        padding: 0.6rem 1.2rem 0.6rem 0.95rem;
        border-radius: var(--radius-pill);
        background: hsl(var(--foreground));
        font-size: var(--text-body);
        font-weight: 600;
        color: hsl(var(--background));
        cursor: pointer;
        transition: opacity 0.15s;
    }

    .demo:hover:not(:disabled) {
        opacity: 0.88;
    }

    .demo:disabled {
        opacity: 0.6;
        cursor: default;
    }

    .own {
        margin: clamp(1.25rem, 4vh, 2rem) 0 0;
        font-size: var(--text-body);
        line-height: 1.5;
        color: hsl(var(--muted-foreground));
        text-wrap: pretty;
    }

    .drop {
        margin-top: 0.75rem;
    }

    .safe,
    .quick {
        margin: 0.65rem 0 0;
        font-size: var(--text-small);
        color: hsl(var(--muted-foreground));
    }

    .quick button {
        font-weight: 600;
        color: hsl(var(--foreground));
        text-decoration: underline;
        text-decoration-color: hsl(var(--foreground) / 0.35);
        text-decoration-thickness: 2px;
        text-underline-offset: 3px;
        cursor: pointer;
        transition: text-decoration-color 0.15s;
    }

    .quick button:hover {
        text-decoration-color: hsl(var(--foreground));
    }

    .tiles {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 1.25rem;
        margin: 0;
        padding: 0;
        list-style: none;
    }

    .tile {
        display: flex;
        flex-direction: column;
        overflow: hidden;
        border: 1px solid hsl(var(--border));
        border-radius: var(--radius-lg);
        background: hsl(var(--card));
        color: inherit;
        text-decoration: none;
        transition: border-color 0.15s;
    }

    .tile:hover {
        border-color: var(--module-fill);
    }

    /* The page as captured, uncropped: an explorer is as wide as the window
       it was captured in, 1224 by 800. */
    .picture {
        display: block;
        aspect-ratio: 1224 / 800;
        border-bottom: 1px solid hsl(var(--border));
    }

    /* A tile left alone on its row takes all of it, cropped to the others' height. */
    @media (min-width: 600px) {
        .tiles li:last-child:nth-child(odd) {
            grid-column: 1 / -1;
        }

        .tiles li:last-child:nth-child(odd) .picture {
            aspect-ratio: 2448 / 800;
            overflow: hidden;
        }
    }

    .name {
        display: flex;
        align-items: center;
        gap: 0.4rem;
        height: var(--caption);
        padding: 0 0.9rem;
        font-size: var(--text-body);
        font-weight: 600;
        color: hsl(var(--heading));
    }

    .name :global(svg) {
        color: var(--module-accent);
    }

    /* Too narrow for the two side by side: the modules under the drop zone. */
    @media (max-width: 959px) {
        .intro {
            grid-template-columns: minmax(0, 1fr);
        }

        .pitch {
            min-height: 0;
        }
    }

    @media (max-width: 599px) {
        .tiles {
            grid-template-columns: minmax(0, 1fr);
        }
    }
</style>
