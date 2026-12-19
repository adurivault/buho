<script lang="ts">
    import { resolve } from '$app/paths';
    import { POSITIONS_SOURCES } from '#lib/visualizations/positionsGuide.ts';
</script>

<!-- Never drawn: the load sends every visit on to one of these. -->
<ul>
    {#each POSITIONS_SOURCES as source (source.id)}
        <li>
            <a href={resolve('/positions/guide/[source]', { source: source.id })}>{source.title}</a>
        </li>
    {/each}
</ul>
