<script lang="ts">
    import { resolve } from '$app/paths';
    import { GUIDE_SOURCES } from '#lib/visualizations/messagesGuide.ts';
</script>

<!-- Never drawn: the load sends every visit on to one of these. -->
<ul>
    {#each GUIDE_SOURCES as source (source.id)}
        <li>
            <a href={resolve('/messages/guide/[source]', { source: source.id })}>{source.title}</a>
        </li>
    {/each}
</ul>
