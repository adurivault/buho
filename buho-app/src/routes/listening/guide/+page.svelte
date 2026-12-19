<script lang="ts">
    import { resolve } from '$app/paths';
    import { LISTENING_SOURCES } from '#lib/visualizations/listeningGuide.ts';
</script>

<!-- Never drawn: the load sends every visit on to one of these. -->
<ul>
    {#each LISTENING_SOURCES as source (source.id)}
        <li>
            <a href={resolve('/listening/guide/[source]', { source: source.id })}>{source.title}</a>
        </li>
    {/each}
</ul>
