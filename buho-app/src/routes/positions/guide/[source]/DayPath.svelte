<script lang="ts">
    import DayLine, { type DayMark } from '#lib/components/guide/DayLine.svelte';
    import DayPicker from '#lib/components/guide/DayPicker.svelte';
    import DayPointsMap from '#lib/components/visualizations/guide/DayPointsMap.svelte';
    import { getGuideContext } from '#lib/guide/guide.svelte.ts';
    import { formatDay } from '#lib/utils/dates.ts';

    /** The day picked, on its line and on the map: a mark hovered on one shows on the other. */
    interface Props {
        points: Array<{ lat: number; lon: number }>;
        /** One mark per point, its index as id. */
        marks: DayMark[];
    }

    let { points, marks }: Props = $props();

    const { guide } = getGuideContext();

    let hovered = $state<string | null>(null);
    let selected = $state<string | null>(null);
    const active = $derived(hovered ?? selected);

    $effect(() => {
        void guide.day;
        hovered = null;
        selected = null;
    });
</script>

<DayPicker />
<DayLine
    {marks}
    {selected}
    label="Every point of {formatDay(guide.day ?? '')}"
    onHover={(id) => (hovered = id)}
    onSelect={(id) => (selected = id)}
/>
<div class="map">
    <DayPointsMap {points} active={active === null ? null : Number(active)} />
</div>

<style>
    .map {
        margin-top: 0.75rem;
    }
</style>
