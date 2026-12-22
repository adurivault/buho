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
    { key: 'totalMinutes', label: 'Minutes listened' },
    { key: 'playCount', label: 'Plays' },
    { key: 'uniqueTracks', label: 'Different tracks' },
    { key: 'repeatIntensity', label: 'Plays per track' },
    { key: 'activeDays', label: 'Days with a play' },
    { key: 'recencyDays', label: 'Days since the last play', format: days },
    { key: 'meanListenDateEpochMs', label: 'Average date of the plays', isDate: true },
    { key: 'listenDateSpreadDays', label: 'Spread of the plays around that date', format: days },
    { key: 'intentionalStartRate', label: 'Plays you started (%)', format: percent },
    { key: 'intentionalStopRate', label: 'Plays you stopped (%)', format: percent },
    { key: 'skipRate', label: 'Plays skipped (%)', format: percent },
    { key: 'shuffleRate', label: 'Plays on shuffle (%)', format: percent },
    { key: 'eveningRate', label: 'Plays between 7 pm and 6 am (%)', format: percent },
];

const TRACK_METRICS: Metric<TrackAnalysis>[] = [
    { key: 'playCount', label: 'Plays' },
    { key: 'totalMinutes', label: 'Minutes listened' },
    { key: 'activeDays', label: 'Days with a play' },
    { key: 'maxSameDayPlays', label: 'Most plays in one day' },
    { key: 'recencyDays', label: 'Days since the last play', format: days },
    { key: 'artistPrevalenceRate', label: "Share of the artist's plays (%)", format: percent },
    { key: 'intentionalityRate', label: 'Plays you started (%)', format: percent },
    { key: 'skipRate', label: 'Plays skipped (%)', format: percent },
];

const DAY_METRICS: Metric<DayAnalysis>[] = [
    { key: 'dateEpochMs', label: 'Date', isDate: true },
    { key: 'playCount', label: 'Plays' },
    { key: 'totalMinutes', label: 'Minutes listened' },
    { key: 'uniqueArtists', label: 'Different artists' },
    { key: 'uniqueTracks', label: 'Different tracks' },
    { key: 'repeatIntensity', label: 'Plays per track' },
    { key: 'maxSameTrackPlays', label: 'Most plays of one track' },
    { key: 'meanListenHour', label: 'Average hour of the plays' },
    { key: 'intentionalStartRate', label: 'Plays you started (%)', format: percent },
    { key: 'intentionalStopRate', label: 'Plays you stopped (%)', format: percent },
    { key: 'skipRate', label: 'Plays skipped (%)', format: percent },
    { key: 'shuffleRate', label: 'Plays on shuffle (%)', format: percent },
    { key: 'eveningRate', label: 'Plays between 7 pm and 6 am (%)', format: percent },
];

/**
 * Charts the guide's narrative doesn't need but worth keeping: the track
 * race (a second race straight after the artist one adds nothing to the story)
 * and the free-axis scatters, which are exploratory by nature.
 */
export const sections: Section[] = [
    { id: 'track-duration-race', component: TrackDurationRaceSection },
    {
        id: 'artist-metrics-scatter',
        component: MetricsScatterSection,
        props: {
            title: 'Your artists, by any two measures',
            intro: 'One dot per artist with at least twenty plays. Pick what each axis measures. You started a play when you picked the track or pressed play, next or previous; otherwise the one before it had ended.',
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
            title: 'Your tracks, by any two measures',
            intro: 'One dot per track. Pick what each axis measures.',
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
            title: 'Your days, by any two measures',
            intro: 'One dot per day. Pick what each axis measures.',
            control: 'daily-metrics-scatter',
            shareName: 'daily-metrics',
            load: getDayAnalysis,
            name: (row: DayAnalysis) => row.date,
            metrics: DAY_METRICS,
            axes: ['dateEpochMs', 'playCount'],
        },
    },
];
