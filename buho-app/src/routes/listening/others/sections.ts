import type { Component } from 'svelte';
import MetricsScatterSection from '#lib/components/sections/MetricsScatterSection.svelte';
import TrackDurationRaceSection from '#lib/components/sections/TrackDurationRaceSection.svelte';
import {
    getArtistAnalysis,
    getDayAnalysis,
    getTrackAnalysis,
    type ArtistAnalysis,
    type DayAnalysis,
    type TrackAnalysis,
} from '#lib/data/queries/listeningAnalysisQueries.ts';
import type { Metric } from '#lib/visualizations/d3/metricScatter.ts';

export interface Section {
    id: string;
    // A registry of unrelated components: each one's props are checked where it
    // is written, not through this list.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    component: Component<any>;
    props?: Record<string, unknown>;
}

const percent = (value: number) => `${value.toLocaleString()}%`;
const days = (value: number) => `${value.toLocaleString()} d`;

const ARTIST_METRICS: Metric<ArtistAnalysis>[] = [
    { key: 'totalMinutes', label: 'Listening time (minutes)' },
    { key: 'playCount', label: 'Number of plays' },
    { key: 'uniqueTracks', label: 'Unique tracks' },
    { key: 'intentionalStopRate', label: 'Intentional stop rate (%)', format: percent },
    { key: 'shuffleRate', label: 'Shuffle play rate (%)', format: percent },
    { key: 'intentionalStartRate', label: 'Intentional start rate (%)', format: percent },
    { key: 'meanListenDateEpochMs', label: 'Mean listen date', isDate: true },
    { key: 'listenDateVarianceDays2', label: 'Listen date variance (days²)' },
    { key: 'eveningRate', label: 'Evening listening rate (7pm-5am) (%)', format: percent },
    { key: 'recencyDays', label: 'Recency (days since last listen)', format: days },
    { key: 'activeDays', label: 'Active days' },
    { key: 'skipRate', label: 'Skip rate (%)', format: percent },
    { key: 'repeatIntensity', label: 'Repeat intensity (plays/track)' },
];

const TRACK_METRICS: Metric<TrackAnalysis>[] = [
    { key: 'playCount', label: 'Plays' },
    { key: 'totalMinutes', label: 'Listening time (minutes)' },
    { key: 'intentionalityRate', label: 'Intentionality rate (%)', format: percent },
    { key: 'skipRate', label: 'Skip rate (%)', format: percent },
    { key: 'recencyDays', label: 'Recency (days)', format: days },
    { key: 'maxSameDayPlays', label: 'Max plays in a single day' },
    { key: 'artistPrevalenceRate', label: 'Prevalence within the artist (%)', format: percent },
    { key: 'activeDays', label: 'Active days' },
];

const DAY_METRICS: Metric<DayAnalysis>[] = [
    { key: 'dateEpochMs', label: 'Date', isDate: true },
    { key: 'playCount', label: 'Plays' },
    { key: 'totalMinutes', label: 'Listening time (minutes)' },
    { key: 'uniqueArtists', label: 'Unique artists' },
    { key: 'uniqueTracks', label: 'Unique tracks' },
    { key: 'maxSameTrackPlays', label: 'Max plays of a single track' },
    { key: 'shuffleRate', label: 'Shuffle rate (%)', format: percent },
    { key: 'intentionalStopRate', label: 'Intentional stop rate (%)', format: percent },
    { key: 'intentionalStartRate', label: 'Intentional start rate (%)', format: percent },
    { key: 'skipRate', label: 'Skip rate (%)', format: percent },
    { key: 'eveningRate', label: 'Evening listening rate (7pm-5am) (%)', format: percent },
    { key: 'meanListenHour', label: 'Mean listen hour' },
    { key: 'repeatIntensity', label: 'Repeat intensity (plays/track)' },
];

/**
 * Charts that don't serve the guide's narrative but are worth keeping: the track
 * race (a second race straight after the artist one adds nothing to the story)
 * and the free-axis scatters, which are exploratory by nature.
 */
export const sections: Section[] = [
    { id: 'track-duration-race', component: TrackDurationRaceSection },
    {
        id: 'artist-metrics-scatter',
        component: MetricsScatterSection,
        props: {
            title: 'Artists: scatter plot',
            intro: 'Each artist is a point. Pick the X/Y axes from the available metrics.',
            control: 'artist-scatter',
            shareName: 'artist-metrics',
            load: getArtistAnalysis,
            name: (row: ArtistAnalysis) => row.artist,
            metrics: ARTIST_METRICS,
            axes: ['totalMinutes', 'repeatIntensity'],
        },
    },
    {
        id: 'track-metrics-scatter',
        component: MetricsScatterSection,
        props: {
            title: 'Tracks: scatter plot',
            intro: 'One point = one track (track + artist). Pick the axes from the available metrics.',
            control: 'track-scatter',
            shareName: 'track-metrics',
            load: getTrackAnalysis,
            name: (row: TrackAnalysis) => `${row.track} — ${row.artist}`,
            metrics: TRACK_METRICS,
            axes: ['playCount', 'totalMinutes'],
        },
    },
    {
        id: 'daily-metrics-scatter',
        component: MetricsScatterSection,
        props: {
            title: 'Days: scatter plot',
            intro: 'One point = one day. Freely pick the axes from the daily metrics.',
            control: 'daily-metrics-scatter',
            shareName: 'daily-metrics',
            load: getDayAnalysis,
            name: (row: DayAnalysis) => row.date,
            metrics: DAY_METRICS,
            axes: ['dateEpochMs', 'playCount'],
        },
    },
];
