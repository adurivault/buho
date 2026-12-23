import type { SceneKind } from './photos';

/**
 * Everywhere the demo life goes, away from Paris: what each place is called,
 * what there is to see and photograph, and how far its clock is from home's.
 *
 * Where it all is on the map — the tour of each city, the stations and airports
 * it is reached by, the streets between them — is fetched by
 * `scripts/fetch-demo-routes.mjs`; the railways, the ferries and the flight
 * paths are in `lines.ts`. A new destination is an entry in the three.
 */

export type City = keyof typeof PLACES;

export interface Destination {
    name: string;
    lat: number;
    lon: number;
    /** Minutes its clock is ahead of the one at home. */
    clock?: number;
    /** The stops of its tour, as Maps names them: the bed, which has no name, then the sights. */
    sights: string[];
    /** What its pictures are of. */
    scenes: SceneKind[];
    /** Where a day out goes from there, and how. */
    excursions?: { to: string; mode: 'car' | 'train' }[];
}

const PLACES = {
    // The long-standing ones: the sea, the parents', two cities.
    marseille: {
        name: 'Marseille',
        lat: 43.2958,
        lon: 5.3752,
        sights: [
            '',
            'Gare Saint-Charles',
            'Vieux-Port',
            'Notre-Dame de la Garde',
            'Vallon des Auffes',
            'MuCEM',
            'Le Panier',
            'Cours Julien',
        ],
        scenes: ['sea', 'city', 'sea', 'table'],
        excursions: [{ to: 'cassis', mode: 'train' }],
    },
    rome: {
        name: 'Rome',
        lat: 41.8955,
        lon: 12.492,
        sights: [
            '',
            'Colosseum',
            'Roman Forum',
            'Pantheon',
            'Piazza Navona',
            'Trevi Fountain',
            'Spanish Steps',
            'Trastevere',
        ],
        scenes: ['city', 'museum', 'city', 'table'],
    },
    barcelona: {
        name: 'Barcelona',
        lat: 41.392,
        lon: 2.165,
        sights: [
            '',
            'Sagrada Família',
            'Passeig de Gràcia',
            'Barri Gòtic',
            'El Born',
            'Barceloneta',
            'Montjuïc',
        ],
        scenes: ['city', 'sea', 'city', 'table'],
    },
    biarritz: {
        name: 'Biarritz',
        lat: 43.483,
        lon: -1.559,
        sights: [
            '',
            'Grande Plage',
            'Rocher de la Vierge',
            'Port des Pêcheurs',
            'Côte des Basques',
            'Phare de Biarritz',
        ],
        scenes: ['sea', 'sea', 'city', 'table'],
        excursions: [{ to: 'sanSebastian', mode: 'car' }],
    },
    quiberon: {
        name: 'Quiberon',
        lat: 47.4842,
        lon: -3.1192,
        sights: ['', 'Port Maria', 'Côte Sauvage', 'Pointe du Percho', 'Beg Rohu'],
        scenes: ['sea', 'sea', 'park', 'table'],
        excursions: [{ to: 'vannes', mode: 'car' }],
    },
    annecy: {
        name: 'Annecy',
        lat: 45.9012,
        lon: 6.1205,
        sights: ['', 'Vieille ville', 'Le Pâquier', 'Pont des Amours', 'Imperial Palace'],
        scenes: ['mountain', 'mountain', 'forest', 'table'],
        excursions: [
            { to: 'laClusaz', mode: 'car' },
            { to: 'chamonix', mode: 'car' },
            { to: 'geneva', mode: 'car' },
        ],
    },

    // Weekends.
    lille: {
        name: 'Lille',
        lat: 50.6365,
        lon: 3.0635,
        sights: ['', 'Grand Place', 'Vieux-Lille', 'Citadelle de Lille', 'Palais des Beaux-Arts'],
        scenes: ['city', 'table', 'museum'],
    },
    lyon: {
        name: 'Lyon',
        lat: 45.7676,
        lon: 4.8344,
        sights: [
            '',
            'Vieux Lyon',
            'Basilique de Fourvière',
            'Place Bellecour',
            'La Croix-Rousse',
            "Parc de la Tête d'Or",
        ],
        scenes: ['city', 'table', 'park'],
    },
    strasbourg: {
        name: 'Strasbourg',
        lat: 48.582,
        lon: 7.744,
        sights: [
            '',
            'Cathédrale de Strasbourg',
            'Petite France',
            'Place Broglie',
            "Parc de l'Orangerie",
        ],
        scenes: ['city', 'city', 'table'],
    },
    bordeaux: {
        name: 'Bordeaux',
        lat: 44.838,
        lon: -0.5745,
        sights: ['', "Miroir d'eau", 'Porte Cailhau', 'Marché des Capucins', 'Quai des Chartrons'],
        scenes: ['city', 'table', 'city'],
    },
    london: {
        name: 'London',
        lat: 51.5246,
        lon: -0.1244,
        clock: -60,
        sights: [
            '',
            'British Museum',
            'Covent Garden',
            'Trafalgar Square',
            'Tate Modern',
            'Borough Market',
            'Shoreditch',
        ],
        scenes: ['city', 'museum', 'table'],
    },
    amsterdam: {
        name: 'Amsterdam',
        lat: 52.3664,
        lon: 4.8846,
        sights: ['', 'Anne Frank House', 'Dam Square', 'Rijksmuseum', 'Vondelpark'],
        scenes: ['city', 'museum', 'park'],
    },
    etretat: {
        name: 'Étretat',
        lat: 49.7065,
        lon: 0.2057,
        sights: ['', "Plage d'Étretat", "Falaise d'Aval", "Falaise d'Amont"],
        scenes: ['sea', 'sea', 'table'],
    },
    sarlat: {
        name: 'Sarlat',
        lat: 44.89,
        lon: 1.2165,
        sights: ['', 'Marché couvert de Sarlat', 'Jardin du Plantier'],
        scenes: ['city', 'table', 'park'],
    },

    // The second job sends them there.
    berlin: {
        name: 'Berlin',
        lat: 52.5273,
        lon: 13.402,
        sights: [
            '',
            'Moritzplatz coworking',
            'Brandenburger Tor',
            'Alexanderplatz',
            'Museumsinsel',
            'Gedenkstätte Berliner Mauer',
        ],
        scenes: ['city', 'night', 'table'],
    },

    // The longer journeys, stage by stage.
    malaga: {
        name: 'Málaga',
        lat: 36.7215,
        lon: -4.4214,
        sights: ['', 'Catedral de Málaga', 'Alcazaba', 'Playa de la Malagueta'],
        scenes: ['sea', 'city', 'table'],
    },
    ronda: {
        name: 'Ronda',
        lat: 36.7425,
        lon: -5.164,
        sights: ['', 'Puente Nuevo', 'Plaza Duquesa de Parcent'],
        scenes: ['mountain', 'city', 'table'],
    },
    seville: {
        name: 'Seville',
        lat: 37.3925,
        lon: -5.994,
        sights: [
            '',
            'Catedral de Sevilla',
            'Real Alcázar',
            'Plaza de España',
            'Las Setas',
            'Triana',
        ],
        scenes: ['city', 'museum', 'city', 'table'],
    },
    cordoba: {
        name: 'Córdoba',
        lat: 37.8842,
        lon: -4.777,
        sights: ['', 'Mezquita-Catedral', 'Puente Romano', 'Alcázar de los Reyes Cristianos'],
        scenes: ['city', 'museum', 'table'],
    },
    granada: {
        name: 'Granada',
        lat: 37.1765,
        lon: -3.598,
        sights: [
            '',
            'Catedral de Granada',
            'Mirador de San Nicolás',
            'Alhambra',
            'Paseo de los Tristes',
        ],
        scenes: ['city', 'mountain', 'museum', 'table'],
    },
    munich: {
        name: 'Munich',
        lat: 48.1365,
        lon: 11.5665,
        sights: ['', 'Marienplatz', 'Viktualienmarkt', 'Englischer Garten', 'Alte Pinakothek'],
        scenes: ['city', 'park', 'table'],
    },
    vienna: {
        name: 'Vienna',
        lat: 48.2025,
        lon: 16.3615,
        sights: [
            '',
            'Stephansdom',
            'Hofburg',
            'Kunsthistorisches Museum',
            'Naschmarkt',
            'Belvedere',
        ],
        scenes: ['city', 'museum', 'table'],
    },
    budapest: {
        name: 'Budapest',
        lat: 47.4985,
        lon: 19.0605,
        sights: [
            '',
            "St. Stephen's Basilica",
            'Hungarian Parliament',
            "Fisherman's Bastion",
            'Buda Castle',
            'Central Market Hall',
        ],
        scenes: ['city', 'night', 'city', 'table'],
    },
    venice: {
        name: 'Venice',
        lat: 45.4405,
        lon: 12.3285,
        sights: [
            '',
            'Ponte di Rialto',
            'Piazza San Marco',
            "Ponte dell'Accademia",
            'Riva degli Schiavoni',
            'Cannaregio',
        ],
        scenes: ['sea', 'city', 'museum', 'table'],
    },
    tokyo: {
        name: 'Tokyo',
        lat: 35.711,
        lon: 139.7925,
        clock: 7 * 60,
        sights: [
            '',
            'Sensō-ji',
            'Ueno Park',
            'Akihabara',
            'Imperial Palace East Gardens',
            'Meiji Jingū',
            'Shibuya Crossing',
            'Shinjuku Golden Gai',
        ],
        scenes: ['city', 'night', 'table', 'park'],
        excursions: [{ to: 'kamakura', mode: 'train' }],
    },
    kyoto: {
        name: 'Kyoto',
        lat: 35.0045,
        lon: 135.7625,
        clock: 7 * 60,
        sights: [
            '',
            'Nishiki Market',
            'Yasaka Shrine',
            'Kiyomizu-dera',
            'Ginkaku-ji',
            'Fushimi Inari Taisha',
            'Arashiyama',
        ],
        scenes: ['forest', 'city', 'park', 'table'],
        excursions: [{ to: 'nara', mode: 'train' }],
    },
    hiroshima: {
        name: 'Hiroshima',
        lat: 34.3935,
        lon: 132.4615,
        clock: 7 * 60,
        sights: ['', 'Atomic Bomb Dome', 'Hiroshima Peace Memorial Museum', 'Hiroshima Castle'],
        scenes: ['city', 'museum', 'table'],
    },
    osaka: {
        name: 'Osaka',
        lat: 34.6735,
        lon: 135.501,
        clock: 7 * 60,
        sights: ['', 'Dōtonbori', 'Shinsekai', 'Osaka Castle', 'Umeda Sky Building'],
        scenes: ['night', 'table', 'city'],
    },
    athens: {
        name: 'Athens',
        lat: 37.9775,
        lon: 23.7265,
        clock: 60,
        sights: ['', 'Acropolis', 'Acropolis Museum', 'Ancient Agora', 'Lycabettus Hill'],
        scenes: ['city', 'museum', 'table'],
    },
    naxos: {
        name: 'Naxos',
        lat: 37.1035,
        lon: 25.377,
        clock: 60,
        sights: ['', 'Portara', 'Kastro of Naxos', 'Agios Georgios Beach', 'Agios Prokopios'],
        scenes: ['sea', 'sea', 'table'],
    },
    santorini: {
        name: 'Santorini',
        lat: 36.4165,
        lon: 25.4315,
        clock: 60,
        sights: ['', 'Fira', 'Imerovigli', 'Oia'],
        scenes: ['sea', 'city', 'sea', 'table'],
    },
    lisbon: {
        name: 'Lisbon',
        lat: 38.7115,
        lon: -9.143,
        clock: -60,
        sights: [
            '',
            'Praça do Comércio',
            'Sé de Lisboa',
            'Castelo de São Jorge',
            'Miradouro de São Pedro de Alcântara',
            'Mosteiro dos Jerónimos',
        ],
        scenes: ['city', 'sea', 'table'],
        excursions: [{ to: 'sintra', mode: 'train' }],
    },
    porto: {
        name: 'Porto',
        lat: 41.1475,
        lon: -8.6135,
        clock: -60,
        sights: ['', 'Livraria Lello', 'Ribeira', 'Vila Nova de Gaia', 'Casa da Música'],
        scenes: ['city', 'sea', 'table'],
    },
    marrakech: {
        name: 'Marrakech',
        lat: 31.6295,
        lon: -7.9845,
        clock: -60,
        sights: ['', 'Jemaa el-Fnaa', 'Koutoubia', 'Souk Semmarine', 'Jardin Majorelle'],
        scenes: ['city', 'table', 'park'],
    },
    newyork: {
        name: 'New York',
        lat: 40.7135,
        lon: -73.956,
        clock: -6 * 60,
        sights: [
            '',
            'McCarren Park',
            'DUMBO',
            'Brooklyn Bridge',
            'One World Trade Center',
            'Washington Square Park',
            'High Line',
            'Times Square',
            'The Metropolitan Museum of Art',
        ],
        scenes: ['city', 'museum', 'night', 'table'],
    },
} satisfies Record<string, Destination>;

export const DESTINATIONS: Record<City, Destination> = PLACES;
