import { onDestroy, onMount } from 'svelte';
import type { IControl, LngLatBoundsLike, Map as MaplibreMap, MapOptions } from 'maplibre-gl';
import type { MapboxOverlay } from '@deck.gl/mapbox';
import { themeStore } from '#lib/stores/themeStore.svelte.ts';
import { basemapStyle } from './basemap';
import { loadMaplibre } from './maplibre';

/** Typed loosely, to keep deck.gl's generics out of the components. */
type LayerClass = new (props: unknown) => unknown;

/** The deck.gl layers a map draws with, loaded with it. */
export interface LayerClasses {
    ScatterplotLayer: LayerClass;
    LineLayer: LayerClass;
    IconLayer: LayerClass;
}

interface DeckMapConfig {
    container: () => HTMLElement | null;
    options?: Omit<Partial<MapOptions>, 'container' | 'style'>;
    /** Flat, north up, with zoom buttons that stay out of the exports. */
    zoomButtons?: boolean;
    /** What is drawn over the basemap, underneath first. */
    layers: (classes: LayerClasses) => unknown[];
    /** The map exists, its style still to load: the time to listen to it. */
    onReady: (map: MaplibreMap) => void;
}

/**
 * A map with data drawn on it: the app's basemap, redrawn when the theme
 * changes, under a deck.gl overlay. To be created while a component is being
 * set up: it is built once the component is mounted and goes with it.
 */
export class DeckMap {
    /** Null until the libraries have loaded, and once the component is gone. */
    map: MaplibreMap | null = null;
    ready = $state(false);
    /**
     * Whether the reader has taken the view over, by a wheel, a press (a drag,
     * the zoom buttons) or a key. MapLibre's own move events do not say whether
     * a wheel zoom was the reader's.
     */
    moved = false;

    #overlay: MapboxOverlay | null = null;
    #classes: LayerClasses | null = null;
    #layers: DeckMapConfig['layers'];

    constructor({ container, options, zoomButtons, layers, onReady }: DeckMapConfig) {
        this.#layers = layers;
        let destroyed = false;
        let theme = themeStore.theme;

        onMount(async () => {
            const [maplibre, { MapboxOverlay }, deckLayers] = await Promise.all([
                loadMaplibre(),
                import('@deck.gl/mapbox'),
                import('@deck.gl/layers'),
            ]);
            const host = container();
            if (destroyed || !host) return;

            theme = themeStore.theme;
            const map = new maplibre.Map({ ...options, container: host, style: basemapStyle() });
            if (zoomButtons) {
                map.dragRotate.disable();
                map.touchZoomRotate.disableRotation();
                map.addControl(new maplibre.NavigationControl({ showCompass: false }), 'top-right');
                host.querySelector('.maplibregl-ctrl-top-right')?.setAttribute(
                    'data-export-hide',
                    ''
                );
            }
            // Over the map, not interleaved into it: deck.gl's interleaved mode
            // reads MapLibre internals that MapLibre 6 no longer has.
            this.#overlay = new MapboxOverlay({ interleaved: false, layers: [] });
            map.addControl(this.#overlay as unknown as IControl);
            for (const type of ['wheel', 'pointerdown', 'keydown'] as const) {
                host.addEventListener(type, () => (this.moved = true), { passive: true });
            }
            this.#classes = deckLayers as unknown as LayerClasses;
            this.map = map;
            onReady(map);
            this.ready = true;
        });

        onDestroy(() => {
            destroyed = true;
            this.map?.remove();
            this.map = null;
            this.#overlay = null;
        });

        // A new style keeps the camera and the overlay.
        $effect(() => {
            const next = themeStore.theme;
            if (!this.ready || next === theme) return;
            theme = next;
            this.map?.setStyle(basemapStyle());
        });
    }

    /** Draw the layers as they now are. */
    draw() {
        if (!this.#overlay || !this.#classes) return;
        this.#overlay.setProps({ layers: this.#layers(this.#classes) as never });
    }

    /**
     * Fit the view to `bounds`, unless the reader has moved it: what a map shows
     * is rebuilt more than once while an export settles.
     */
    frame(bounds: LngLatBoundsLike | null) {
        if (!bounds || this.moved) return;
        this.map?.fitBounds(bounds, { padding: 24, animate: false });
    }
}
