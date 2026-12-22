<script lang="ts">
    import type { DateRange, DayAmount } from '#lib/data/queries/common.ts';
    import { Guide } from '#lib/guide/guide.svelte.ts';
    import DayPicker from './DayPicker.svelte';
    import GuideFigure from './GuideFigure.svelte';
    import GuideShell from './GuideShell.svelte';
    import GuideStep from './GuideStep.svelte';
    import GuideValue from './GuideValue.svelte';

    interface Props {
        history: () => Promise<DayAmount[]>;
        total: (range: DateRange | undefined) => Promise<number>;
    }

    let { history, total }: Props = $props();

    const guide = new Guide({
        module: 'listening',
        source: 'spotify',
        rows: 'plays',
        read: (range) => ({ history: history(), total: total(range) }),
        holds: (figures) => figures.total > 0,
    });
</script>

<GuideShell
    {guide}
    steps={[
        { id: 'first', title: 'The first part' },
        { id: 'listening-day', title: 'The second part' },
    ]}
    unit={{ one: 'play', many: 'plays' }}
    sample="an invented history"
>
    {#snippet lede()}Every play is in it.{/snippet}

    <GuideStep id="first">
        <p>There are <GuideValue value={() => guide.figures!.total.toLocaleString()} /> of them.</p>
        <GuideFigure caption="Always there." example>An invented half hour</GuideFigure>
    </GuideStep>
    <GuideStep id="listening-day">
        <GuideFigure caption="One day." bare><DayPicker /></GuideFigure>
        <GuideFigure caption="Nothing of it here." ready={false} empty="This export has none.">
            Never drawn
        </GuideFigure>
    </GuideStep>
</GuideShell>
