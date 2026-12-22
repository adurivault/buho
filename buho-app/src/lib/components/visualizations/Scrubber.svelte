<script lang="ts">
    /** The playhead of an animated chart: a thin bar, filled up to where it is. */
    interface Props {
        value: number;
        max: number;
        step: number;
        label: string;
        /** The position as the reader reads it, for assistive technology. */
        valueText?: string;
        onScrub: (value: number) => void;
    }

    let { value, max, step, label, valueText, onScrub }: Props = $props();
</script>

<input
    type="range"
    class="scrubber"
    min="0"
    {max}
    {step}
    {value}
    aria-label={label}
    aria-valuetext={valueText}
    style:--progress="{max > 0 ? (value / max) * 100 : 0}%"
    oninput={(event) => onScrub(+event.currentTarget.value)}
/>

<style>
    .scrubber {
        -webkit-appearance: none;
        appearance: none;
        width: 100%;
        height: 4px;
        border-radius: var(--radius-pill);
        background: linear-gradient(
            to right,
            hsl(var(--foreground) / 0.7) var(--progress, 0%),
            hsl(var(--border)) var(--progress, 0%)
        );
        cursor: pointer;
        outline: none;
    }

    .scrubber::-webkit-slider-thumb {
        -webkit-appearance: none;
        appearance: none;
        width: 13px;
        height: 13px;
        border-radius: 50%;
        background: hsl(var(--foreground));
        box-shadow: 0 0 0 3px hsl(var(--card));
        transition: transform 0.12s ease;
    }

    .scrubber::-moz-range-thumb {
        width: 13px;
        height: 13px;
        border: none;
        border-radius: 50%;
        background: hsl(var(--foreground));
        box-shadow: 0 0 0 3px hsl(var(--card));
    }

    .scrubber:hover::-webkit-slider-thumb,
    .scrubber:active::-webkit-slider-thumb {
        transform: scale(1.18);
    }

    .scrubber:focus-visible::-webkit-slider-thumb {
        box-shadow: 0 0 0 3px hsl(var(--ring) / 0.7);
    }
</style>
