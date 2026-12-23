#!/usr/bin/env node
/**
 * Fetch the street geometry the demo positions sample walks, cycles and drives.
 *
 * The positions map draws real streets under the points, so an invented
 * journey has to follow them or it cuts through buildings. Each route below is
 * asked once of the public OSRM servers (OpenStreetMap data) and saved as an
 * encoded polyline in `src/lib/demo/routes.json`, with the métro stations the
 * sample hops between underground. Nothing here runs in the app: the JSON is
 * committed, and this script only needs re-running when the places change.
 *
 *   node scripts/fetch-demo-routes.mjs
 *
 * Routes © OpenStreetMap contributors, ODbL; computed with OSRM.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const OUT = fileURLToPath(new URL('../src/lib/demo/routes.json', import.meta.url));

/** [lat, lon]. Invented addresses on real streets; the sights are the sights. */
const P = {
    // Paris, the first home and job, then the second.
    homeA: [48.86505, 2.3738],
    homeB: [48.8269, 2.3501],
    officeA: [48.8743, 2.3292],
    officeB: [48.8343, 2.3708],
    lunchA: [48.8715, 2.3344],
    lunchB: [48.8362, 2.364],
    market: [48.849, 2.3786],
    pigalle: [48.8813, 2.3376],
    belleville: [48.8723, 2.377],
    montparnasseFriends: [48.839, 2.3238],
    barA: [48.8642, 2.3788],
    barB: [48.8278, 2.3521],
    cinemaA: [48.8855, 2.3721],
    cinemaB: [48.8326, 2.3774],
    louvre: [48.8606, 2.3376],
    orsay: [48.86, 2.3266],
    pompidou: [48.8606, 2.3522],
    buttesN: [48.883, 2.3815],
    buttesS: [48.8785, 2.3845],
    vincennes: [48.833, 2.413],
    luxembourg: [48.8462, 2.3371],
    montsourisN: [48.8245, 2.3385],
    montsourisS: [48.8205, 2.3395],
    montsourisW: [48.822, 2.336],
    quaiGare: [48.836, 2.373],
    bercy: [48.835, 2.385],
    quaiBernard: [48.847, 2.36],
    gareDeLyon: [48.8443, 2.3743],
    montparnasse: [48.8412, 2.32],
    gareDuNord: [48.8809, 2.3553],
    gareDeLest: [48.8768, 2.3591],
    saintLazare: [48.8765, 2.3252],
    orly: [48.7262, 2.3652],
    cdg: [49.004, 2.5711],
    // Out of town.
    franchard: [48.4155, 2.611],
    franchardW: [48.41, 2.6005],
    franchardS: [48.406, 2.616],
    franchardE: [48.4135, 2.6235],
    chantilly: [49.1875, 2.4596],
    vernon: [49.0925, 1.4775],
    parents: [45.9012, 6.1205],
    quiberon: [47.4842, -3.1192],
    // Evenings and weekends across town.
    marais: [48.859, 2.36],
    canal: [48.8722, 2.364],
    montmartre: [48.8855, 2.3335],
    batignolles: [48.886, 2.317],
    bastille: [48.8532, 2.3725],
    saintGermain: [48.854, 2.333],
    villette: [48.8938, 2.39],
    pereLachaise: [48.861, 2.3933],
    monceau: [48.8796, 2.3089],
    bercyVillage: [48.8325, 2.386],
    // Friends who moved out of the centre.
    montreuil: [48.8622, 2.4413],
    boulogne: [48.8396, 2.2399],
    saintDenis: [48.9362, 2.3574],
};

/** Reached from either flat, on foot or by bike, both ways. */
const SPOTS = [
    'marais',
    'canal',
    'montmartre',
    'batignolles',
    'bastille',
    'saintGermain',
    'villette',
    'pereLachaise',
    'monceau',
    'bercyVillage',
    'buttesS',
    'luxembourg',
];

/** Too far to walk: by bike only, both ways. */
const SUBURBS = ['montreuil', 'boulogne', 'saintDenis'];

/** The same commute by other streets, through a waypoint. */
const VARIANTS = {
    'bike:homeA>officeA~1': ['bike', ['homeA', [48.87, 2.348], 'officeA']],
    'bike:homeA>officeA~2': ['bike', ['homeA', [48.8655, 2.342], 'officeA']],
    'bike:officeA>homeA~1': ['bike', ['officeA', [48.8705, 2.352], 'homeA']],
    'bike:homeB>officeB~1': ['bike', ['homeB', [48.8314, 2.3557], 'officeB']],
    'foot:homeB>officeB~1': ['foot', ['homeB', [48.827, 2.364], 'officeB']],
    'foot:officeB>homeB~1': ['foot', ['officeB', [48.8314, 2.3557], 'homeB']],
    'foot:homeA>market~1': ['foot', ['homeA', [48.857, 2.3795], 'market']],
};

/** Each destination's tour: where it sleeps first, then the sights in walking order. */
const TOURS = {
    marseille: [
        [43.2958, 5.3752],
        [43.3026, 5.3806],
        [43.2951, 5.374],
        [43.284, 5.3713],
        [43.2853, 5.3504],
        [43.2966, 5.3606],
        [43.299, 5.368],
        [43.2935, 5.3835],
    ],
    rome: [
        [41.8955, 12.492],
        [41.8902, 12.4922],
        [41.8925, 12.4853],
        [41.8986, 12.4769],
        [41.8992, 12.4731],
        [41.9009, 12.4833],
        [41.9057, 12.4823],
        [41.8897, 12.4697],
    ],
    barcelona: [
        [41.392, 2.165],
        [41.4036, 2.1744],
        [41.3917, 2.1649],
        [41.3833, 2.1777],
        [41.385, 2.183],
        [41.3784, 2.1925],
        [41.3712, 2.1695],
    ],
    biarritz: [
        [43.483, -1.559],
        [43.484, -1.5585],
        [43.4847, -1.566],
        [43.484, -1.564],
        [43.479, -1.565],
        [43.494, -1.547],
    ],
    quiberon: [
        [47.4842, -3.1192],
        [47.476, -3.124],
        [47.4855, -3.137],
        [47.4985, -3.1455],
        [47.4935, -3.12],
    ],
    annecy: [
        [45.9012, 6.1205],
        [45.899, 6.128],
        [45.902, 6.134],
        [45.901, 6.137],
        [45.9065, 6.1405],
    ],
    // Weekends, by train or by car.
    lille: [
        [50.6365, 3.0635],
        [50.637, 3.063],
        [50.6413, 3.0598],
        [50.6385, 3.0525],
        [50.6306, 3.0625],
    ],
    lyon: [
        [45.7676, 4.8344],
        [45.7622, 4.8271],
        [45.7623, 4.8227],
        [45.7578, 4.832],
        [45.774, 4.831],
        [45.7793, 4.8529],
    ],
    strasbourg: [
        [48.582, 7.744],
        [48.5818, 7.7509],
        [48.5807, 7.7405],
        [48.5846, 7.7506],
        [48.5917, 7.7693],
    ],
    bordeaux: [
        [44.838, -0.5745],
        [44.8416, -0.5697],
        [44.8353, -0.5668],
        [44.8306, -0.567],
        [44.8527, -0.5706],
    ],
    london: [
        [51.5246, -0.1244],
        [51.5194, -0.127],
        [51.5117, -0.124],
        [51.508, -0.1281],
        [51.5076, -0.0994],
        [51.5055, -0.091],
        [51.5257, -0.0766],
    ],
    amsterdam: [
        [52.3664, 4.8846],
        [52.3752, 4.884],
        [52.373, 4.8926],
        [52.36, 4.8852],
        [52.358, 4.8686],
    ],
    etretat: [
        [49.7065, 0.2057],
        [49.7078, 0.202],
        [49.7065, 0.194],
        [49.7125, 0.2095],
    ],
    sarlat: [
        [44.89, 1.2165],
        [44.8893, 1.217],
        [44.895, 1.2145],
    ],
    // For the second job.
    berlin: [
        [52.5273, 13.402],
        [52.5011, 13.4185],
        [52.5163, 13.3777],
        [52.5219, 13.4132],
        [52.5169, 13.401],
        [52.5353, 13.3903],
    ],
    // Longer journeys, stage by stage.
    malaga: [
        [36.7215, -4.4214],
        [36.7202, -4.4194],
        [36.7211, -4.4155],
        [36.7192, -4.4045],
    ],
    ronda: [
        [36.7425, -5.164],
        [36.7407, -5.1659],
        [36.738, -5.1652],
    ],
    seville: [
        [37.3925, -5.994],
        [37.386, -5.9926],
        [37.3831, -5.9902],
        [37.3772, -5.9869],
        [37.3933, -5.9917],
        [37.3855, -6.0035],
    ],
    cordoba: [
        [37.8842, -4.777],
        [37.8789, -4.7794],
        [37.8765, -4.7785],
        [37.8768, -4.7819],
    ],
    granada: [
        [37.1765, -3.598],
        [37.1763, -3.599],
        [37.1812, -3.5926],
        [37.1762, -3.5895],
        [37.1786, -3.5936],
    ],
    munich: [
        [48.1365, 11.5665],
        [48.1373, 11.5755],
        [48.1351, 11.5763],
        [48.1525, 11.592],
        [48.1483, 11.57],
    ],
    vienna: [
        [48.2025, 16.3615],
        [48.2085, 16.3731],
        [48.2066, 16.3654],
        [48.2038, 16.3617],
        [48.1986, 16.3637],
        [48.1915, 16.3806],
    ],
    budapest: [
        [47.4985, 19.0605],
        [47.5009, 19.0539],
        [47.5071, 19.0457],
        [47.5022, 19.0348],
        [47.4963, 19.0396],
        [47.487, 19.0583],
    ],
    venice: [
        [45.4405, 12.3285],
        [45.438, 12.3359],
        [45.4341, 12.3388],
        [45.4309, 12.3297],
        [45.4349, 12.3498],
        [45.4455, 12.3265],
    ],
    tokyo: [
        [35.711, 139.7925],
        [35.7148, 139.7967],
        [35.7153, 139.7742],
        [35.6997, 139.7714],
        [35.6852, 139.7528],
        [35.6764, 139.6993],
        [35.6595, 139.7005],
        [35.6938, 139.7036],
    ],
    kyoto: [
        [35.0045, 135.7625],
        [35.005, 135.7649],
        [35.0037, 135.7785],
        [34.9949, 135.785],
        [35.027, 135.7982],
        [34.9671, 135.7727],
        [35.0094, 135.6668],
    ],
    hiroshima: [
        [34.3935, 132.4615],
        [34.3955, 132.4536],
        [34.3915, 132.4531],
        [34.4027, 132.4592],
    ],
    osaka: [
        [34.6735, 135.501],
        [34.6687, 135.5013],
        [34.6525, 135.5063],
        [34.6873, 135.5262],
        [34.7055, 135.49],
    ],
    athens: [
        [37.9775, 23.7265],
        [37.9715, 23.7257],
        [37.9684, 23.7285],
        [37.9755, 23.7225],
        [37.9819, 23.743],
    ],
    naxos: [
        [37.1035, 25.377],
        [37.1103, 25.3723],
        [37.1059, 25.3756],
        [37.0901, 25.3627],
        [37.0795, 25.3525],
    ],
    santorini: [
        [36.4165, 25.4315],
        [36.4208, 25.4305],
        [36.4315, 25.4225],
        [36.4618, 25.3753],
    ],
    lisbon: [
        [38.7115, -9.143],
        [38.7075, -9.1364],
        [38.7098, -9.1326],
        [38.7139, -9.1335],
        [38.7151, -9.1457],
        [38.6972, -9.2063],
    ],
    porto: [
        [41.1475, -8.6135],
        [41.1458, -8.6147],
        [41.1405, -8.613],
        [41.1375, -8.609],
        [41.1579, -8.6291],
    ],
    marrakech: [
        [31.6295, -7.9845],
        [31.6258, -7.9891],
        [31.6241, -7.9935],
        [31.6319, -7.9864],
        [31.6415, -8.0033],
    ],
    newyork: [
        [40.7135, -73.956],
        [40.7206, -73.9614],
        [40.7025, -73.9893],
        [40.7061, -73.9969],
        [40.7127, -74.0134],
        [40.7309, -73.9973],
        [40.748, -74.0048],
        [40.758, -73.9855],
        [40.7794, -73.9632],
    ],
};

/** Which journeys, by which profile. Both directions are fetched, since one-way streets differ. */
const PAIRS = [
    // First home.
    ['bike', 'homeA', 'officeA'],
    ['foot', 'officeA', 'lunchA'],
    ['foot', 'homeA', 'market'],
    ['foot', 'homeA', 'belleville'],
    ['foot', 'homeA', 'barA'],
    ['bike', 'homeA', 'cinemaA'],
    ['foot', 'homeA', 'pompidou'],
    ['foot', 'pompidou', 'louvre'],
    ['foot', 'louvre', 'homeA'],
    ['bike', 'homeA', 'vincennes'],
    ['foot', 'homeA', 'gareDeLyon'],
    ['bike', 'homeA', 'montparnasse'],
    ['car', 'homeA', 'orly'],
    // Second home.
    ['bike', 'homeB', 'officeB'],
    ['foot', 'homeB', 'officeB'],
    ['foot', 'officeB', 'lunchB'],
    ['bike', 'homeB', 'market'],
    ['foot', 'homeB', 'montparnasseFriends'],
    ['foot', 'homeB', 'barB'],
    ['foot', 'homeB', 'cinemaB'],
    ['foot', 'homeB', 'luxembourg'],
    ['foot', 'luxembourg', 'orsay'],
    ['bike', 'orsay', 'homeB'],
    ['bike', 'homeB', 'vincennes'],
    ['foot', 'homeB', 'gareDeLyon'],
    ['foot', 'homeB', 'montparnasse'],
    ['car', 'homeB', 'orly'],
    // Out of town, by car.
    ['car', 'homeA', 'franchard'],
    ['car', 'homeB', 'franchard'],
    ['car', 'homeA', 'parents'],
    ['car', 'homeB', 'parents'],
    ['car', 'homeA', 'quiberon'],
    ['car', 'homeB', 'quiberon'],
    ['car', 'homeA', 'etretat'],
    ['car', 'homeB', 'etretat'],
    ['car', 'homeA', 'sarlat'],
    ['car', 'homeB', 'sarlat'],
    ['car', 'homeA', 'cdg'],
    ['car', 'homeB', 'cdg'],
    // Round Andalusia.
    ['car', 'malaga', 'ronda'],
    ['car', 'ronda', 'seville'],
    ['car', 'seville', 'cordoba'],
    ['car', 'cordoba', 'granada'],
    ['car', 'granada', 'malaga'],
    // A day out from where a trip sleeps.
    ['car', 'annecy', 'chamonix'],
    ['car', 'annecy', 'laClusaz'],
    ['car', 'annecy', 'geneva'],
    ['car', 'quiberon', 'vannes'],
    ['car', 'biarritz', 'sanSebastian'],
    // The move, across town.
    ['car', 'homeA', 'homeB'],
];

/** Where a day out from a trip goes, there and back. */
const EXCURSIONS = {
    chamonix: [45.9237, 6.8694],
    laClusaz: [45.9045, 6.4233],
    geneva: [46.2017, 6.1466],
    vannes: [47.6553, -2.7585],
    sanSebastian: [43.3204, -1.9845],
    cassis: [43.2142, 5.5385],
    sintra: [38.7976, -9.3905],
    kamakura: [35.3258, 139.5565],
    nara: [34.6851, 135.843],
};

/** The stations, airports and ports a city is reached by, and how one goes on to the bed. */
const GATES = {
    'marseille:train': ['foot', [43.3026, 5.3806]],
    'biarritz:train': ['car', [43.4597, -1.5454]],
    'rome:plane': ['car', [41.8003, 12.2389]],
    'barcelona:plane': ['car', [41.2974, 2.0833]],
    'annecy:train': ['foot', [45.902, 6.1217]],
    'lille:train': ['foot', [50.639, 3.0758]],
    'lyon:train': ['foot', [45.7605, 4.8597]],
    'strasbourg:train': ['foot', [48.585, 7.7345]],
    'bordeaux:train': ['foot', [44.8257, -0.556]],
    'london:train': ['foot', [51.5317, -0.1262]],
    'amsterdam:train': ['foot', [52.3791, 4.9003]],
    'berlin:plane': ['car', [52.3667, 13.5033]],
    'malaga:plane': ['car', [36.6749, -4.4991]],
    'munich:train': ['foot', [48.1403, 11.5583]],
    'vienna:train': ['foot', [48.185, 16.3779]],
    'budapest:train': ['foot', [47.5003, 19.0839]],
    'venice:train': ['foot', [45.441, 12.321]],
    'tokyo:plane': ['car', [35.5494, 139.7798]],
    'tokyo:train': ['car', [35.6812, 139.7671]],
    'kyoto:train': ['foot', [34.9858, 135.7588]],
    'hiroshima:train': ['foot', [34.3977, 132.4754]],
    'osaka:train': ['car', [34.7025, 135.4959]],
    'osaka:plane': ['car', [34.4347, 135.244]],
    'athens:plane': ['car', [37.9364, 23.9445]],
    'athens:ferry': ['car', [37.944, 23.6415]],
    'naxos:ferry': ['foot', [37.1075, 25.374]],
    'santorini:ferry': ['car', [36.3862, 25.4305]],
    'santorini:plane': ['car', [36.4035, 25.4765]],
    'lisbon:plane': ['car', [38.7756, -9.1354]],
    'lisbon:train': ['foot', [38.7139, -9.1225]],
    'porto:train': ['car', [41.1488, -8.5853]],
    'porto:plane': ['car', [41.2371, -8.6705]],
    'marrakech:plane': ['car', [31.6005, -8.0255]],
    'newyork:plane': ['car', [40.6446, -73.7828]],
    'cassis:train': ['foot', [43.2355, 5.5535]],
    'sintra:train': ['foot', [38.7989, -9.3862]],
    'kamakura:train': ['foot', [35.3189, 139.5506]],
    'nara:train': ['foot', [34.6813, 135.8189]],
};

/** Loops, one direction only: they start and end at the same place. */
const LOOPS = {
    runA: ['foot', ['homeA', 'canal', 'buttesN', 'buttesS', 'homeA']],
    runB: ['foot', ['homeB', 'montsourisN', 'montsourisS', 'montsourisW', 'homeB']],
    longRunB: ['foot', ['homeB', 'quaiGare', 'bercy', 'quaiBernard', 'homeB']],
    walkVincennesA: ['foot', ['vincennes', [48.8285, 2.4215], [48.8365, 2.4245], 'vincennes']],
    hikeFranchard: ['foot', ['franchard', 'franchardW', 'franchardS', 'franchardE', 'franchard']],
    hikeChantilly: ['foot', ['chantilly', [49.1936, 2.4853], [49.154, 2.4835], 'chantilly']],
    hikeVernon: ['foot', ['vernon', [49.0755, 1.5335], [49.0905, 1.505], 'vernon']],
    // A Sunday out on the bike: the canal de l'Ourcq, and the loop of the Marne.
    rideA: ['bike', ['homeA', 'villette', [48.9355, 2.531], [48.8775, 2.59], 'vincennes', 'homeA']],
    rideB: ['bike', ['homeB', 'vincennes', [48.8365, 2.484], [48.7905, 2.4775], 'homeB']],
};

/** The métro lines the sample rides, by station, in riding order. */
const METRO = {
    line3: [
        'Parmentier',
        'République',
        'Temple',
        'Arts et Métiers',
        'Réaumur - Sébastopol',
        'Sentier',
        'Bourse',
        'Quatre-Septembre',
        'Opéra',
        'Havre - Caumartin',
    ],
    line2: [
        'Ménilmontant',
        'Couronnes',
        'Belleville',
        'Colonel Fabien',
        'Jaurès',
        'Stalingrad',
        'La Chapelle',
        'Barbès - Rochechouart',
        'Anvers',
        'Pigalle',
    ],
    line7: [
        "Place d'Italie",
        'Les Gobelins',
        'Censier - Daubenton',
        'Place Monge',
        'Jussieu',
        'Sully - Morland',
        'Pont Marie',
        'Châtelet',
        'Pont Neuf',
        'Palais Royal - Musée du Louvre',
        'Pyramides',
        'Opéra',
        "Chaussée d'Antin - La Fayette",
        'Le Peletier',
        'Cadet',
    ],
    line5: [
        "Place d'Italie",
        'Campo-Formio',
        'Saint-Marcel',
        "Gare d'Austerlitz",
        'Quai de la Rapée',
        'Bastille',
        'Bréguet - Sabin',
        'Richard-Lenoir',
        'Oberkampf',
        'République',
        'Jacques Bonsergent',
        "Gare de l'Est",
        'Gare du Nord',
    ],
};

const SERVERS = {
    foot: 'https://routing.openstreetmap.de/routed-foot/route/v1/driving',
    bike: 'https://routing.openstreetmap.de/routed-bike/route/v1/driving',
    car: 'https://router.project-osrm.org/route/v1/driving',
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const at = (point) =>
    typeof point === 'string' ? (P[point] ?? TOURS[point]?.[0] ?? EXCURSIONS[point]) : point;

async function route(profile, points) {
    const coords = points.map((p) => `${at(p)[1]},${at(p)[0]}`).join(';');
    // Long drives keep OSRM's own simplification; streets keep every bend.
    const overview = profile === 'car' ? 'simplified' : 'full';
    const url = `${SERVERS[profile]}/${coords}?overview=${overview}&geometries=polyline`;
    for (let attempt = 0; attempt < 4; attempt += 1) {
        const response = await fetch(url, { headers: { 'User-Agent': 'buho-demo-routes' } });
        if (response.ok) {
            const body = await response.json();
            if (body.code === 'Ok') return body.routes[0].geometry;
        }
        await sleep(2000 * (attempt + 1));
    }
    throw new Error(`No route for ${profile} ${coords}`);
}

const fold = (name) =>
    name
        .normalize('NFD')
        .replace(/[̀-ͯ]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]/g, '');

async function stations() {
    const query =
        '[out:json][timeout:60];node["railway"="station"]["station"="subway"](48.80,2.22,48.92,2.47);out;';
    const response = await fetch('https://overpass-api.de/api/interpreter', {
        method: 'POST',
        body: `data=${encodeURIComponent(query)}`,
        headers: { 'User-Agent': 'buho-demo-routes' },
    });
    const { elements } = await response.json();
    const byName = new Map(elements.map((e) => [fold(e.tags.name ?? ''), [e.lat, e.lon]]));

    const out = {};
    for (const [line, names] of Object.entries(METRO)) {
        out[line] = names.map((name) => {
            const found = byName.get(fold(name));
            if (!found) throw new Error(`No station "${name}"`);
            return [Number(found[0].toFixed(5)), Number(found[1].toFixed(5))];
        });
    }
    return out;
}

// First, so a refusal costs nothing.
const metro = await stations();

// Only what is missing: a re-run after adding places fetches just those.
const previous = existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')).routes : {};
const routes = { ...previous };
for (const spot of SUBURBS) {
    for (const home of ['homeA', 'homeB']) PAIRS.push(['bike', home, spot]);
}
for (const spot of SPOTS) {
    for (const home of ['homeA', 'homeB']) {
        for (const profile of ['foot', 'bike']) PAIRS.push([profile, home, spot]);
    }
}
let count = 0;
const total = PAIRS.length * 2 + Object.keys(LOOPS).length;

for (const [profile, from, to] of PAIRS) {
    for (const [a, b] of [
        [from, to],
        [to, from],
    ]) {
        const key = `${profile}:${a}>${b}`;
        if (!routes[key]) {
            routes[key] = await route(profile, [a, b]);
            await sleep(700);
        }
        process.stdout.write(`\r${++count}/${total} routes`);
    }
}
for (const [name, [profile, points]] of Object.entries(LOOPS)) {
    if (!routes[`${profile}:${name}`]) {
        routes[`${profile}:${name}`] = await route(profile, points);
        await sleep(700);
    }
    process.stdout.write(`\r${++count}/${total} routes`);
}
for (const [key, [profile, points]] of Object.entries(VARIANTS)) {
    if (!routes[key]) {
        routes[key] = await route(profile, points);
        await sleep(700);
    }
}

for (const [gate, [profile, from]] of Object.entries(GATES)) {
    if (!routes[`arrive:${gate}`]) {
        routes[`arrive:${gate}`] = await route(profile, [from, gate.split(':')[0]]);
        await sleep(700);
    }
}

// Each tour, leg by leg in order, and every stop's way back to where it sleeps.
for (const [city, stops] of Object.entries(TOURS)) {
    for (let i = 0; i < stops.length - 1; i += 1) {
        if (!routes[`foot:${city}:${i}>${i + 1}`]) {
            routes[`foot:${city}:${i}>${i + 1}`] = await route('foot', [stops[i], stops[i + 1]]);
            await sleep(700);
        }
    }
    for (let i = 1; i < stops.length; i += 1) {
        if (!routes[`foot:${city}:${i}>0`]) {
            routes[`foot:${city}:${i}>0`] = await route('foot', [stops[i], stops[0]]);
            await sleep(700);
        }
    }
    process.stdout.write(`\r${city} tour done          `);
}

writeFileSync(
    OUT,
    JSON.stringify(
        {
            attribution:
                'Routes computed with OSRM from OpenStreetMap data. © OpenStreetMap contributors, ODbL.',
            places: P,
            tours: TOURS,
            excursions: EXCURSIONS,
            gates: Object.fromEntries(Object.entries(GATES).map(([key, [, from]]) => [key, from])),
            routes,
            metro,
        },
        null,
        1
    ) + '\n'
);
console.log(`\nWrote ${Object.keys(routes).length} routes to ${OUT}`);
