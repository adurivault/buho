<!--
    Says why part of the page just failed to load, when a deploy has replaced
    the files this tab was built against and the page could not simply reload:
    usually because that would cost the visitor what they imported (see
    stores/appUpdate.svelte.ts). The choice is theirs: the rest of the page
    still works, and their data is still in it.
-->
<script lang="ts">
    import { appUpdate } from '#lib/stores/appUpdate.svelte.ts';
</script>

{#if appUpdate.needsReload}
    <div class="notice" role="alert">
        <p>
            Buho was updated since this tab opened, and part of this page can't load until it
            reloads.
            {#if appUpdate.losesData}
                Reloading clears what you imported — save your session first, or you'll need to drop
                your files again.
            {/if}
        </p>
        <div class="actions">
            <button class="btn" type="button" onclick={() => (appUpdate.needsReload = false)}>
                Not now
            </button>
            <button class="btn primary" type="button" onclick={() => location.reload()}>
                Reload
            </button>
        </div>
    </div>
{/if}

<style>
    .notice {
        position: fixed;
        z-index: 150;
        left: 50%;
        bottom: 1rem;
        transform: translateX(-50%);
        width: min(34rem, calc(100vw - 2rem));
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 0.6rem 1rem;
        padding: 0.75rem 0.9rem;
        font-size: var(--text-body);
        color: hsl(var(--card-foreground));
        background: hsl(var(--card));
        border: 1px solid hsl(var(--border));
        border-radius: var(--radius-lg);
        box-shadow: 0 6px 24px hsl(0 0% 0% / 0.12);
    }

    p {
        flex: 1 1 18rem;
        margin: 0;
        line-height: 1.45;
    }

    .actions {
        display: flex;
        gap: 0.4rem;
        margin-left: auto;
    }

    .btn {
        border: none;
        border-radius: var(--radius-pill);
        padding: 0.3rem 0.8rem;
        font-size: var(--text-small);
        white-space: nowrap;
        cursor: pointer;
        color: hsl(var(--muted-foreground));
        background: transparent;
    }

    .btn:hover {
        color: hsl(var(--foreground));
        background: hsl(var(--accent));
    }

    .btn.primary {
        color: hsl(var(--primary-foreground));
        background: hsl(var(--primary));
        font-weight: 600;
    }

    .btn.primary:hover {
        opacity: 0.9;
    }

    /* Clear of the bottom navigation bar the rail becomes on a phone. */
    @media (max-width: 767px) {
        .notice {
            bottom: calc(var(--nav-rail-size) + env(safe-area-inset-bottom, 0px) + 0.75rem);
        }
    }
</style>
