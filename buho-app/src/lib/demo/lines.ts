import type { LatLon } from './agenda';

/**
 * The ways between cities that no street follows: railways, ferries and flights.
 *
 * Placed by hand on the stations and junctions each line really goes through,
 * then smoothed: right to a few kilometres, which is all that shows at the scale
 * a train ride is looked at. The two ends are the platforms and the quays.
 */

export interface Line {
    path: LatLon[];
    /** How fast it goes door to door, stops included. */
    kmh: number;
    /** The Paris station it leaves from, for the lines that start there. */
    station?: 'gareDeLyon' | 'montparnasse' | 'gareDuNord' | 'gareDeLest';
}

/** Paris to Mâcon, which everything to the south-east shares. */
const SUD_EST: LatLon[] = [
    [48.8443, 2.3743],
    [48.66, 2.56],
    [48.39, 2.98],
    [48.0, 3.72],
    [47.7, 4.07],
    [47.27, 4.28],
    [46.765, 4.497],
    [46.283, 4.779],
];

/** Paris to Bordeaux. */
const SUD_OUEST: LatLon[] = [
    [48.8412, 2.32],
    [48.7256, 2.2605],
    [48.43, 1.82],
    [48.08, 1.14],
    [47.385, 0.69],
    [46.582, 0.333],
    [45.6534, 0.1652],
    [44.8257, -0.556],
];

/** Paris to Lille, then Brussels or the tunnel. */
const NORD: LatLon[] = [
    [48.8809, 2.3553],
    [48.98, 2.47],
    [49.4, 2.72],
    [49.859, 2.832],
    [50.29, 2.9],
    [50.639, 3.0758],
];

/** Paris to Strasbourg. */
const EST: LatLon[] = [
    [48.8768, 2.3591],
    [48.93, 2.72],
    [49.06, 3.35],
    [49.214, 3.994],
    [48.978, 5.27],
    [48.947, 6.169],
    [48.8, 7.2],
    [48.585, 7.7345],
];

/**
 * Every line by its two ends, `from>to`; the way back is the same line read
 * backwards.
 */
export const RAILS: Record<string, Line> = {
    'paris>marseille': {
        station: 'gareDeLyon',
        kmh: 230,
        path: [
            ...SUD_EST,
            [45.721, 5.076],
            [44.991, 4.978],
            [44.37, 4.73],
            [43.922, 4.786],
            [43.455, 5.317],
            [43.3026, 5.3806],
        ],
    },
    'paris>lyon': {
        station: 'gareDeLyon',
        kmh: 210,
        path: [...SUD_EST, [45.95, 4.86], [45.7605, 4.8597]],
    },
    'paris>annecy': {
        station: 'gareDeLyon',
        kmh: 155,
        path: [
            ...SUD_EST,
            [46.2, 5.215],
            [45.954, 5.342],
            [45.849, 5.785],
            [45.688, 5.909],
            [45.79, 5.95],
            [45.902, 6.1217],
        ],
    },
    'paris>biarritz': {
        station: 'montparnasse',
        kmh: 180,
        path: [
            ...SUD_OUEST,
            [44.2, -0.86],
            [43.7206, -1.0518],
            [43.4963, -1.4697],
            [43.4597, -1.5454],
        ],
    },
    'paris>bordeaux': { station: 'montparnasse', kmh: 240, path: SUD_OUEST },
    'paris>lille': { station: 'gareDuNord', kmh: 210, path: NORD },
    'paris>london': {
        station: 'gareDuNord',
        kmh: 205,
        path: [
            ...NORD,
            [50.74, 2.55],
            [50.901, 1.811],
            [50.9229, 1.78],
            [51.0977, 1.155],
            [51.1435, 0.875],
            [51.35, 0.53],
            [51.443, 0.321],
            [51.525, 0.12],
            [51.5317, -0.1262],
        ],
    },
    'paris>amsterdam': {
        station: 'gareDuNord',
        kmh: 165,
        path: [
            ...NORD.slice(0, -1),
            [50.58, 3.1],
            [50.61, 3.65],
            [50.736, 4.24],
            [50.8358, 4.336],
            [51.217, 4.421],
            [51.55, 4.66],
            [51.925, 4.469],
            [52.309, 4.762],
            [52.3791, 4.9003],
        ],
    },
    'paris>strasbourg': { station: 'gareDeLest', kmh: 220, path: EST },
    'paris>munich': {
        station: 'gareDeLest',
        kmh: 145,
        path: [
            ...EST,
            [48.71, 8.11],
            [48.9935, 8.402],
            [48.95, 8.96],
            [48.784, 9.1817],
            [48.62, 9.75],
            [48.3995, 9.983],
            [48.45, 10.28],
            [48.3655, 10.8858],
            [48.1403, 11.5583],
        ],
    },
    'munich>vienna': {
        kmh: 115,
        path: [
            [48.1403, 11.5583],
            [47.85, 12.119],
            [47.8129, 13.0458],
            [48.01, 13.72],
            [48.2903, 14.2919],
            [48.122, 14.878],
            [48.2083, 15.624],
            [48.185, 16.3779],
        ],
    },
    'vienna>budapest': {
        kmh: 100,
        path: [
            [48.185, 16.3779],
            [48.02, 16.78],
            [47.912, 17.156],
            [47.6815, 17.635],
            [47.72, 18.1],
            [47.586, 18.392],
            [47.46, 18.85],
            [47.5003, 19.0839],
        ],
    },
    'budapest>venice': {
        kmh: 80,
        path: [
            [47.5003, 19.0839],
            [47.44, 18.95],
            [47.184, 18.424],
            [46.906, 18.05],
            [46.75, 17.55],
            [46.452, 16.983],
            [46.42, 16.45],
            [46.394, 15.664],
            [46.228, 15.267],
            [46.07, 14.83],
            [46.058, 14.511],
            [45.774, 14.221],
            [45.657, 13.772],
            [45.823, 13.34],
            [45.63, 12.57],
            [45.482, 12.2317],
            [45.441, 12.321],
        ],
    },
    // Home over the Alps, through Milan and the Fréjus tunnel.
    'paris>venice': {
        station: 'gareDeLyon',
        kmh: 115,
        path: [
            ...SUD_EST,
            [45.721, 5.076],
            [45.571, 5.919],
            [45.52, 6.31],
            [45.277, 6.345],
            [45.193, 6.659],
            [45.078, 6.709],
            [45.14, 7.05],
            [45.0713, 7.6655],
            [45.33, 8.42],
            [45.4865, 9.2045],
            [45.54, 10.21],
            [45.4288, 10.9826],
            [45.4175, 11.8805],
            [45.482, 12.2317],
            [45.441, 12.321],
        ],
    },
    'lisbon>porto': {
        kmh: 110,
        path: [
            [38.7139, -9.1225],
            [38.7678, -9.099],
            [38.96, -8.98],
            [39.247, -8.7],
            [39.463, -8.475],
            [39.915, -8.63],
            [40.225, -8.44],
            [40.6436, -8.6405],
            [41.0, -8.643],
            [41.1488, -8.5853],
        ],
    },
    'tokyo>kyoto': {
        kmh: 215,
        path: [
            [35.6812, 139.7671],
            [35.5068, 139.6176],
            [35.2562, 139.1553],
            [35.1037, 139.0777],
            [35.1269, 138.911],
            [34.9717, 138.389],
            [34.7036, 137.7346],
            [34.7629, 137.3816],
            [35.1709, 136.8815],
            [35.3155, 136.6857],
            [35.3145, 136.2902],
            [34.9858, 135.7588],
        ],
    },
    'kyoto>hiroshima': {
        kmh: 210,
        path: [
            [34.9858, 135.7588],
            [34.7335, 135.5003],
            [34.7063, 135.1958],
            [34.8267, 134.6908],
            [34.6664, 133.9177],
            [34.4891, 133.3617],
            [34.4006, 133.0828],
            [34.3977, 132.4754],
        ],
    },
    'hiroshima>osaka': {
        kmh: 205,
        path: [
            [34.3977, 132.4754],
            [34.4006, 133.0828],
            [34.4891, 133.3617],
            [34.6664, 133.9177],
            [34.8267, 134.6908],
            [34.7063, 135.1958],
            [34.7335, 135.5003],
            [34.7025, 135.4959],
        ],
    },
    // Days out.
    'marseille>cassis': {
        kmh: 50,
        path: [
            [43.3026, 5.3806],
            [43.285, 5.44],
            [43.287, 5.57],
            [43.2355, 5.5535],
        ],
    },
    'lisbon>sintra': {
        kmh: 42,
        path: [
            [38.7139, -9.1225],
            [38.746, -9.102],
            [38.7445, -9.1485],
            [38.743, -9.2],
            [38.758, -9.236],
            [38.767, -9.298],
            [38.7989, -9.3862],
        ],
    },
    'tokyo>kamakura': {
        kmh: 55,
        path: [
            [35.6812, 139.7671],
            [35.6285, 139.7388],
            [35.5311, 139.6967],
            [35.4657, 139.6223],
            [35.354, 139.5313],
            [35.3189, 139.5506],
        ],
    },
    'kyoto>nara': {
        kmh: 52,
        path: [
            [34.9858, 135.7588],
            [34.8905, 135.8007],
            [34.76, 135.81],
            [34.6813, 135.8189],
        ],
    },
    // Out of Paris for a walk.
    'paris>chantilly': {
        station: 'gareDuNord',
        kmh: 85,
        path: [
            [48.8809, 2.3553],
            [48.935, 2.346],
            [49.024, 2.463],
            [49.138, 2.49],
            [49.1875, 2.4596],
        ],
    },
    'paris>vernon': {
        kmh: 90,
        path: [
            [48.8765, 2.3252],
            [48.906, 2.283],
            [48.945, 2.17],
            [48.9327, 2.041],
            [48.9895, 1.703],
            [49.0925, 1.4775],
        ],
    },
};

/** Out of Piraeus and round the islands, clear of the coasts. */
export const FERRIES: Record<string, Line> = {
    'athens>naxos': {
        kmh: 36,
        path: [
            [37.944, 23.6415],
            [37.78, 23.72],
            [37.6, 24.12],
            [37.5, 24.62],
            [37.28, 24.95],
            [37.11, 25.09],
            [37.17, 25.24],
            [37.1075, 25.374],
        ],
    },
    'naxos>santorini': {
        kmh: 36,
        path: [
            [37.1075, 25.374],
            [37.13, 25.31],
            [36.95, 25.33],
            [36.66, 25.45],
            [36.5, 25.36],
            [36.44, 25.36],
            [36.3862, 25.4305],
        ],
    },
};

export interface Flight {
    airport: 'orly' | 'cdg';
    /** Where the plane goes round, when it does not take the shortest way. */
    corridor?: LatLon[];
    /** A change of planes, on the way back. */
    layover?: { id: string; at: LatLon; clock: number; corridor: LatLon[] };
    /** The hours to leave the bed between for the flight home, when it has only the one. */
    leaves?: [number, number];
}

/**
 * How each city is flown to from Paris. The shortest way, for most; no longer to
 * Japan, which goes round Russia by the south, and comes home by the Gulf.
 */
export const FLIGHTS: Record<string, Flight> = {
    rome: { airport: 'orly' },
    barcelona: { airport: 'orly' },
    malaga: { airport: 'orly' },
    lisbon: { airport: 'orly' },
    porto: { airport: 'orly' },
    marrakech: { airport: 'orly' },
    berlin: { airport: 'cdg' },
    athens: { airport: 'cdg' },
    santorini: { airport: 'orly' },
    // The night flight, home in the morning.
    newyork: { airport: 'cdg', leaves: [16.5, 17.3] },
    tokyo: {
        airport: 'cdg',
        corridor: [
            [48.2, 11.5],
            [46.2, 20.5],
            [43.2, 30],
            [41.6, 41.5],
            [41.2, 50],
            [43, 62],
            [43.6, 77],
            [43.2, 90],
            [41, 107],
            [39.6, 118],
            [37.3, 127],
            [36.6, 134],
        ],
    },
    osaka: {
        airport: 'cdg',
        leaves: [8.5, 9.3],
        // From home's end, like every line: the way back is read backwards.
        corridor: [
            [30, 74],
            [27.5, 88],
            [26.5, 102],
            [29.5, 115],
            [32.5, 126],
        ],
        layover: {
            id: 'dubai-airport',
            at: [25.2532, 55.3657],
            clock: 120,
            corridor: [
                [48, 9.5],
                [45, 19],
                [41.5, 29.5],
                [38, 39.5],
                [32.5, 45.8],
                [28.3, 51],
            ],
        },
    },
};
