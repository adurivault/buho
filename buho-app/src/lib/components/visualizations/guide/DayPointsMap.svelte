<script lang="ts">
    import { onMount } from 'svelte';
    import type { GeoJSONSource, Map as MaplibreMap } from 'maplibre-gl';
    import { loadMaplibre } from '#lib/visualizations/maplibre.ts';
    import { themeStore, type Theme } from '#lib/stores/themeStore.svelte.ts';
    import { chartColors, peakColor } from '#lib/visualizations/themeColors.ts';
    import type { ModuleId } from '#lib/data/modules.ts';

    /**
     * One day's points on a map, joined in the order they were recorded, with
     * the one being read drawn large: the "where was I" half of the day step,
     * next to its line of ticks.
     *
     * On the same OpenFreeMap basemap as the other Positions maps. Unjoined,
     * it is a plain scatter: places with no order between them.
     */
    interface Props {
        points: Array<{ lat: number; lon: number }>;
        /** Index of the point being read, or null. */
        active: number | null;
        /** Whether a line joins the points in order. */
        joined?: boolean;
        /** Whose colour the points take. */
        module?: ModuleId;
        label?: string;
    }

    let {
        points,
        active,
        joined = true,
        module = 'positions',
        label = "The day's points on a map",
    }: Props = $props();

    const STYLE_URL: Record<Theme, string> = {
        dark: 'https://tiles.openfreemap.org/styles/dark',
        light: 'https://tiles.openfreemap.org/styles/positron',
    };

    let container: HTMLDivElement;
    let map: MaplibreMap | null = null;
    let loaded = $state(false);
    let appliedTheme: Theme | null = null;

    const lineFeature = $derived({
        type: 'Feature' as const,
        properties: {},
        geometry: {
            type: 'LineString' as const,
            coordinates: joined ? points.map((point) => [point.lon, point.lat]) : [],
        },
    });

    const pointFeatures = $derived({
        type: 'FeatureCollection' as const,
        features: points.map((point) => ({
            type: 'Feature' as const,
            properties: {},
            geometry: { type: 'Point' as const, coordinates: [point.lon, point.lat] },
        })),
    });

    const activeFeature = $derived({
        type: 'FeatureCollection' as const,
        features:
            active !== null && points[active]
                ? [
                      {
                          type: 'Feature' as const,
                          properties: {},
                          geometry: {
                              type: 'Point' as const,
                              coordinates: [points[active].lon, points[active].lat],
                          },
                      },
                  ]
                : [],
    });

    function bounds(): [[number, number], [number, number]] | null {
        if (points.length === 0) return null;
        let [west, south, east, north] = [Infinity, Infinity, -Infinity, -Infinity];
        for (const { lat, lon } of points) {
            west = Math.min(west, lon);
            east = Math.max(east, lon);
            south = Math.min(south, lat);
            north = Math.max(north, lat);
        }
        return [
            [west, south],
            [east, north],
        ];
    }

    /** The sources and layers, again after every style change wipes them. */
    function addLayers() {
        if (!map) return;
        const colour = peakColor(module);
        const { surface } = chartColors();
        map.addSource('day-line', { type: 'geojson', data: lineFeature });
        map.addSource('day-points', { type: 'geojson', data: pointFeatures });
        map.addSource('day-active', { type: 'geojson', data: activeFeature });
        map.addLayer({
            id: 'day-line',
            type: 'line',
            source: 'day-line',
            paint: { 'line-color': colour, 'line-width': 2, 'line-opacity': 0.55 },
        });
        map.addLayer({
            id: 'day-points',
            type: 'circle',
            source: 'day-points',
            paint: { 'circle-color': colour, 'circle-radius': 2.5 },
        });
        map.addLayer({
            id: 'day-active',
            type: 'circle',
            source: 'day-active',
            paint: {
                'circle-color': colour,
                'circle-radius': 8,
                'circle-stroke-color': surface,
                'circle-stroke-width': 2.5,
            },
        });
    }

    function fit(animate: boolean) {
        const box = bounds();
        if (map && box) map.fitBounds(box, { padding: 36, maxZoom: 16, animate });
    }

    onMount(() => {
        let destroyed = false;
        (async () => {
            const maplibre = await loadMaplibre();
            if (destroyed) return;
            appliedTheme = themeStore.theme;
            map = new maplibre.Map({ container, style: STYLE_URL[appliedTheme] });
            map.dragRotate.disable();
            map.touchZoomRotate.disableRotation();
            map.addControl(new maplibre.NavigationControl({ showCompass: false }), 'top-right');
            map.on('load', () => {
                addLayers();
                fit(false);
                loaded = true;
            });
            // A new style drops every source; put the day back on the new one.
            map.on('style.load', () => {
                if (loaded && map && !map.getSource('day-line')) addLayers();
            });
        })();
        return () => {
            destroyed = true;
            map?.remove();
            map = null;
        };
    });

    // A new day: new points, and the camera goes to them.
    $effect(() => {
        const line = lineFeature;
        const all = pointFeatures;
        if (!loaded || !map) return;
        (map.getSource('day-line') as GeoJSONSource | undefined)?.setData(line);
        (map.getSource('day-points') as GeoJSONSource | undefined)?.setData(all);
        fit(true);
    });

    $effect(() => {
        const current = activeFeature;
        if (!loaded || !map) return;
        (map.getSource('day-active') as GeoJSONSource | undefined)?.setData(current);
    });

    $effect(() => {
        const theme = themeStore.theme;
        if (!loaded || !map || theme === appliedTheme) return;
        appliedTheme = theme;
        map.setStyle(STYLE_URL[theme]);
    });
</script>

<div class="day-map" bind:this={container} role="img" aria-label={label}></div>

<style>
    .day-map {
        width: 100%;
        height: 360px;
        border-radius: var(--radius-lg);
        overflow: hidden;
        border: 1px solid hsl(var(--border));
    }
</style>
