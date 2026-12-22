import { describe, it, expect } from 'vitest';
import {
    buildPathHierarchy,
    bucketByShare,
    groupHostsBySite,
    groupQueriesByWord,
    nodeTotal,
    pathRows,
    type FieldLevel,
    type PathRow,
    type TreemapNode,
} from './treemapHierarchy';

describe('pathRows', () => {
    interface Play {
        artist: string;
        album: string;
        track: string | null;
        mins: number;
        url?: string;
    }
    const LEVELS: FieldLevel<Play>[] = [
        { key: 'artist_name', field: 'artist', other: 'Other artists' },
        { key: 'album_name', field: 'album', other: 'Other albums' },
        { key: 'track_name', field: 'track', other: 'Other tracks', label: (t) => `“${t}”` },
    ];
    const play = (artist: string, album: string, track: string | null, mins = 1): Play => ({
        artist,
        album,
        track,
        mins,
    });
    const names = (rows: PathRow[]) =>
        rows.map(({ levels, value }) => [...levels.map((level) => level.name), value]);

    it('adds up the records of one path, by whatever they weigh', () => {
        const plays = [play('A', 'Live', 'Song', 3), play('A', 'Live', 'Song', 4)];
        expect(names(pathRows(plays, LEVELS, (p) => p.mins))).toEqual([['A', 'Live', 'Song', 7]]);
        expect(names(pathRows(plays, LEVELS, () => 1))).toEqual([['A', 'Live', 'Song', 2]]);
    });

    it('does not merge the same album name of two artists', () => {
        const rows = pathRows([play('A', 'Live', 'x'), play('B', 'Live', 'x')], LEVELS, () => 1);
        expect(rows).toHaveLength(2);
    });

    it('skips a level without a value, and drops a record without the first', () => {
        const plays = [
            play('A', 'Unknown', 'x'),
            play('A', '', null),
            play('Unknown', 'Live', 'x'),
        ];
        expect(names(pathRows(plays, LEVELS, () => 1))).toEqual([
            ['A', 'x', 1],
            ['A', 1],
        ]);
    });

    it('carries each level’s key and label, and the first record’s link', () => {
        const plays = [
            { ...play('A', 'Live', 'x'), url: 'https://example.org/1' },
            { ...play('A', 'Live', 'x'), url: 'https://example.org/2' },
        ];
        const [row] = pathRows(
            plays,
            LEVELS,
            () => 1,
            (p) => p.url ?? null
        );
        expect(row.href).toBe('https://example.org/1');
        expect(row.levels[2]).toEqual({ key: 'track_name', name: 'x', label: '“x”' });
    });
});

describe('buildPathHierarchy', () => {
    const lvl = (name: string, key: string) => ({ name, key });

    it('builds a full path, tags each node with its filterKey, and sums values', () => {
        const fr = [
            lvl('France', 'country'),
            lvl('Île-de-France', 'region'),
            lvl('Paris', 'department'),
            lvl('Paris', 'nearest_city'),
        ];
        const root = buildPathHierarchy(
            [
                { levels: fr, value: 10 },
                { levels: fr, value: 5 },
            ],
            'All'
        );
        const country = root.children![0];
        expect(country.name).toBe('France');
        expect(country.filterKey).toBe('country');
        const dept = country.children![0].children![0];
        expect(dept.filterKey).toBe('department');
        const city = dept.children![0];
        expect(city.name).toBe('Paris');
        expect(city.filterKey).toBe('nearest_city');
        expect(city.value).toBe(15);
        expect(city.children).toBeUndefined(); // leaf
    });

    it('compacts skipped levels: a foreign point reaches its city without a department', () => {
        const root = buildPathHierarchy(
            [
                {
                    levels: [
                        lvl('Spain', 'country'),
                        lvl('Madrid', 'region'),
                        lvl('Madrid', 'nearest_city'),
                    ],
                    value: 20,
                },
            ],
            'All'
        );
        const region = root.children![0].children![0];
        expect(region.name).toBe('Madrid');
        expect(region.filterKey).toBe('region');
        const city = region.children![0];
        expect(city.name).toBe('Madrid');
        expect(city.filterKey).toBe('nearest_city'); // city shows, keyed correctly
        expect(city.value).toBe(20);
    });

    it('splits a node that is both a destination and a parent with a "—" leaf', () => {
        const base = [
            lvl('France', 'country'),
            lvl('Île-de-France', 'region'),
            lvl('Paris', 'department'),
        ];
        const root = buildPathHierarchy(
            [
                { levels: [...base, lvl('Paris', 'nearest_city')], value: 10 },
                { levels: base, value: 4 },
            ],
            'All'
        );
        const dept = root.children![0].children![0].children![0];
        expect(dept.name).toBe('Paris');
        expect(dept.value).toBeUndefined();
        const names = dept.children!.map((c) => c.name).sort();
        expect(names).toEqual(['Paris', '—']);
        expect(nodeTotal(dept)).toBe(14); // 10 (city) + 4 (placeholder)
    });

    /**
     * Google activity carries a link per entry, and the treemap opens it from a
     * leaf — so the destination node has to keep it, wherever in the path it
     * lands (a search has no channel, so its leaf sits one ring shallower).
     */
    it('carries an optional href to the destination node', () => {
        const root = buildPathHierarchy(
            [
                {
                    levels: [lvl('YouTube', 'service'), lvl('watched', 'action')],
                    value: 1,
                    href: 'https://www.youtube.com/watch?v=abc',
                },
                { levels: [lvl('Search', 'service'), lvl('searched', 'action')], value: 1 },
            ],
            'All'
        );

        const [youtube, search] = root.children!;
        expect(youtube.children![0].href).toBe('https://www.youtube.com/watch?v=abc');
        expect(search.children![0].href).toBeUndefined();
    });

    it('keeps the first href when rows share a destination', () => {
        const levels = [lvl('YouTube', 'service'), lvl('watched', 'action')];
        const root = buildPathHierarchy(
            [
                { levels, value: 1, href: 'https://first' },
                { levels, value: 1, href: 'https://second' },
            ],
            'All'
        );

        const node = root.children![0].children![0];
        expect(node.href).toBe('https://first');
        expect(node.value).toBe(2);
    });

    /**
     * `name` is what the treemap writes into the cross-filter, so it has to stay
     * the value the data carries. Prettifying it there silently breaks filtering:
     * the store ends up holding "YouTube" while the points carry "youtube", and
     * nothing ever matches. `label` is the display-only escape hatch.
     */
    it('keeps a display label apart from the filter value', () => {
        const root = buildPathHierarchy(
            [
                {
                    levels: [
                        { name: 'youtube', label: 'YouTube', key: 'service' },
                        lvl('watched', 'action'),
                    ],
                    value: 3,
                },
            ],
            'All'
        );

        const service = root.children![0];
        expect(service.name).toBe('youtube'); // what gets filtered on
        expect(service.label).toBe('YouTube'); // what gets shown
        // A level with no label falls back to its name at display time.
        expect(service.children![0].label).toBeUndefined();
    });

    it('marks the "—" leaf as a bucket: it stands for no value to filter on', () => {
        const base = [lvl('France', 'country'), lvl('Bretagne', 'region')];
        const root = buildPathHierarchy(
            [
                { levels: [...base, lvl('Morbihan', 'department')], value: 10 },
                { levels: base, value: 4 },
            ],
            'All'
        );
        const region = root.children![0].children![0];
        expect(region.children!.map((c) => [c.name, c.isOther ?? false])).toEqual([
            ['Morbihan', false],
            ['—', true],
        ]);
    });

    it('keeps apart two levels that hold the same name at the same depth', () => {
        const watched = lvl('watched', 'action');
        const rows: PathRow[] = [
            { levels: [watched, lvl('Lighthouses', 'label')], value: 2 },
            {
                levels: [watched, lvl('Lighthouses', 'secondary'), lvl('Episode 1', 'label')],
                value: 3,
            },
        ];
        // Whichever comes first: a merged node would take its key from there.
        for (const ordered of [rows, rows.toReversed()]) {
            const [action] = buildPathHierarchy(ordered, 'All').children!;
            const byKey = new Map(action.children!.map((c) => [c.filterKey, c]));
            expect(action.children).toHaveLength(2);
            expect(byKey.get('label')).toMatchObject({ name: 'Lighthouses', value: 2 });
            expect(byKey.get('secondary')!.children!.map((c) => c.name)).toEqual(['Episode 1']);
        }
    });

    it('skips rows with no levels', () => {
        const root = buildPathHierarchy(
            [
                { levels: [], value: 5 },
                { levels: [{ name: '', key: 'country' }], value: 3 },
            ],
            'All'
        );
        expect(root.children).toHaveLength(0);
    });
});

describe('nodeTotal', () => {
    it('sums leaf values recursively', () => {
        const root: TreemapNode = {
            name: 'root',
            children: [
                {
                    name: 'a',
                    children: [
                        { name: 'x', value: 10 },
                        { name: 'y', value: 20 },
                    ],
                },
                { name: 'b', value: 5 },
            ],
        };
        expect(nodeTotal(root)).toBe(35);
    });
});

describe('bucketByShare', () => {
    const LEVELS = [
        { key: 'site', other: 'Other sites' },
        { key: 'label', other: 'Other titles' },
    ];
    const tree: TreemapNode = {
        name: 'root',
        children: [
            { name: 'A', value: 9_990, filterKey: 'site' },
            { name: 'B', value: 6, filterKey: 'label' }, // 0.06% of the parent
            { name: 'C', value: 4, filterKey: 'label' }, // 0.04%
        ],
    };

    it('folds only what falls under the given share, and names it after its level', () => {
        const names = (minShare: number) =>
            bucketByShare(tree, minShare, LEVELS).children!.map((c) => c.name);
        expect(names(0.001)).toEqual(['A', 'Other titles']);
        expect(names(0.0005)).toEqual(['A', 'B', 'Other titles']);
        expect(names(0.0001)).toEqual(['A', 'B', 'C']);
    });
});

describe('groupHostsBySite', () => {
    const row = (site: string, host: string, page: string): PathRow => ({
        levels: [
            { name: 'visited', key: 'action' },
            { name: site, key: 'site' },
            { name: host, key: 'domain' },
            { name: page, key: 'label' },
        ],
        value: 1,
    });
    const shape = (rows: PathRow[]) =>
        rows.map((r) => r.levels.slice(1).map((l) => l.label ?? l.name));

    it('keeps a tile per subdomain when a site has several hosts', () => {
        const rows = [
            row('example.org', 'fr.example.org', 'Page one'),
            row('example.org', 'en.example.org', 'Page two'),
        ];
        groupHostsBySite(rows, 'site', 'domain');
        expect(shape(rows)).toEqual([
            ['example.org', 'fr', 'Page one'],
            ['example.org', 'en', 'Page two'],
        ]);
        // The filter still holds the full host.
        expect(rows[0].levels[2].name).toBe('fr.example.org');
    });

    it('sends the bare domain straight to its pages, beside the subdomains', () => {
        const rows = [
            row('example.org', 'example.org', 'Home'),
            row('example.org', 'fr.example.org', 'Page one'),
        ];
        groupHostsBySite(rows, 'site', 'domain');
        expect(shape(rows)).toEqual([
            ['example.org', 'Home'],
            ['example.org', 'fr', 'Page one'],
        ]);
    });

    it('drops the host level of a single-host site and shows that host', () => {
        const rows = [
            row('example.net', 'docs.example.net', 'Guide'),
            row('example.net', 'docs.example.net', 'Reference'),
            row('example.com', 'example.com', 'Home'),
        ];
        groupHostsBySite(rows, 'site', 'domain');
        expect(shape(rows)).toEqual([
            ['docs.example.net', 'Guide'],
            ['docs.example.net', 'Reference'],
            ['example.com', 'Home'],
        ]);
        // …while filtering on the site itself.
        expect(rows[0].levels[1]).toMatchObject({ name: 'example.net', key: 'site' });
    });

    it('leaves rows without a site alone', () => {
        const rows: PathRow[] = [
            {
                levels: [
                    { name: 'searched', key: 'action' },
                    { name: 'some query', key: 'label' },
                ],
                value: 1,
            },
        ];
        groupHostsBySite(rows, 'site', 'domain');
        expect(shape(rows)).toEqual([['some query']]);
    });
});

describe('groupQueriesByWord', () => {
    const row = (word: string, query: string, service = 'search'): PathRow => ({
        levels: [
            { name: service, key: 'service' },
            { name: word, key: 'first_word' },
            { name: query, key: 'label' },
        ],
        value: 1,
    });
    const shape = (rows: PathRow[]) => rows.map((r) => r.levels.slice(1).map((l) => l.name));

    it('puts a one-word query in the group its word opens', () => {
        const rows = [row('google', 'google'), row('google', 'google maps')];
        groupQueriesByWord(rows, 'first_word', 'label');
        expect(shape(rows)).toEqual([
            ['google', 'google'],
            ['google', 'google maps'],
        ]);
    });

    it('drops the word of a query no longer one shares', () => {
        const rows = [row('duckdb', 'duckdb'), row('duckdb', 'DuckDB'), row('python', 'python 3')];
        groupQueriesByWord(rows, 'first_word', 'label');
        expect(shape(rows)).toEqual([['duckdb'], ['DuckDB'], ['python', 'python 3']]);
    });

    it('looks for the longer query under the same parent only', () => {
        const rows = [row('google', 'google'), row('google', 'google maps', 'video-search')];
        groupQueriesByWord(rows, 'first_word', 'label');
        expect(shape(rows)).toEqual([['google'], ['google', 'google maps']]);
    });

    it('leaves rows without a word alone', () => {
        const rows: PathRow[] = [{ levels: [{ name: 'Some page', key: 'label' }], value: 1 }];
        groupQueriesByWord(rows, 'first_word', 'label');
        expect(rows[0].levels).toEqual([{ name: 'Some page', key: 'label' }]);
    });
});
