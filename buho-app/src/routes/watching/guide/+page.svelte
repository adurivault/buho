<script lang="ts">
    import { resolve } from '$app/paths';
    import { guidesOf } from '#lib/guide/guides.ts';
</script>

<!-- Never drawn: the load sends every visit on to one of these. -->
<ul>
    {#each guidesOf('watching') as source (source.id)}
        <li>
            <a href={resolve('/watching/guide/[source]', { source: source.id })}>{source.title}</a>
        </li>
    {/each}
</ul>
