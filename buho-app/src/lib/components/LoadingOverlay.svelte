<script lang="ts">
    import { Loader2 } from '@lucide/svelte';

    let { message }: { message: string } = $props();
</script>

<div
    class="absolute inset-0 z-50 flex flex-col items-center justify-center bg-black/50 backdrop-blur-sm transition-all"
    role="status"
    aria-live="polite"
>
    <div class="flex flex-col items-center gap-4 p-6 text-white rounded-md">
        <Loader2 class="h-10 w-10 animate-spin" style="color: var(--module-accent)" />
        <p class="text-lg font-medium animate-pulse">{message}</p>
    </div>
</div>
