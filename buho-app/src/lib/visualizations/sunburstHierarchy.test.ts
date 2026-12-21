import { describe, it, expect } from 'vitest';
import {
    buildSunburstHierarchy,
    buildPathHierarchy,
    bucketByDegree,
    bucketByShare,
    groupHostsBySite,
    groupQueriesByWord,
    nodeTotal,
    type PathRow,
    type SunburstNode,
} from './sunburstHierarchy';
import type { ArtistSunburstRow } from '#lib/data/queries/artistQueries.ts';

describe('buildSunburstHierarchy', () => {
    it('builds a full 3-level tree from flat rows', () => {
        const rows: ArtistSunburstRow[] = [
            {
                artist: 'Artist A',
                album: 'Album A',
                track: 'Song 1',
                minutes: 100,
                playCount: 30,
                trackUri: 'spotify:track:1',
            },
            {
                artist: 'Artist A',
                album: 'Album A',
                track: 'Song 2',
                minutes: 50,
                playCount: 15,
                trackUri: null,
            },
            {
                artist: 'Artist A',
                album: 'Album B',
                track: 'Song 3',
                minutes: 40,
                playCount: 12,
                trackUri: null,
            },
            {
                artist: 'Artist B',
                album: 'Album C',
                track: 'Song 4',
                minutes: 80,
                playCount: 25,
                trackUri: null,
            },
        ];

        const root = buildSunburstHierarchy(rows);

        expect(root.children).toHaveLength(2);
        const artistA = root.children![0];
        expect(artistA.name).toBe('Artist A');
        expect(artistA.children).toHaveLength(2);
        expect(artistA.children![0].children).toHaveLength(2);
        expect(artistA.children![0].children![0]).toEqual({
            name: 'Song 1',
            value: 100,
            playCount: 30,
            trackUri: 'spotify:track:1',
        });
    });

    it('sizes arcs by plays when asked, keeping minutes on the leaf', () => {
        // The two measures rank differently on purpose: a long track played once
        // outweighs a short one played often by time, and loses by plays.
        const rows: ArtistSunburstRow[] = [
            {
                artist: 'Long',
                album: 'A',
                track: 'Epic',
                minutes: 100,
                playCount: 2,
                trackUri: null,
            },
            {
                artist: 'Short',
                album: 'B',
                track: 'Jingle',
                minutes: 20,
                playCount: 40,
                trackUri: null,
            },
        ];

        const byPlays = buildSunburstHierarchy(rows, 'plays');

        expect(nodeTotal(byPlays.children![0])).toBe(2);
        expect(nodeTotal(byPlays.children![1])).toBe(40);
        // playCount still rides along, so a tooltip can show both.
        expect(byPlays.children![1].children![0].children![0].playCount).toBe(40);
    });

    it('defaults to minutes, so the ranking flips between the two', () => {
        const rows: ArtistSunburstRow[] = [
            {
                artist: 'Long',
                album: 'A',
                track: 'Epic',
                minutes: 100,
                playCount: 2,
                trackUri: null,
            },
            {
                artist: 'Short',
                album: 'B',
                track: 'Jingle',
                minutes: 20,
                playCount: 40,
                trackUri: null,
            },
        ];

        const byMinutes = buildSunburstHierarchy(rows);

        expect(nodeTotal(byMinutes.children![0])).toBe(100);
        expect(nodeTotal(byMinutes.children![1])).toBe(20);
    });

    it('keeps a play whose duration was never recorded, weightless but counted', () => {
        // Deezer writes no duration for some of its oldest plays. In "plays" mode
        // they must still count; in "time" mode they simply weigh nothing.
        const rows: ArtistSunburstRow[] = [
            {
                artist: 'Yuksek',
                album: 'On A Train EP',
                track: 'On A Train',
                minutes: 0,
                playCount: 3,
                trackUri: null,
            },
        ];

        expect(nodeTotal(buildSunburstHierarchy(rows, 'plays'))).toBe(3);
        expect(nodeTotal(buildSunburstHierarchy(rows, 'minutes'))).toBe(0);
    });

    it('does not merge identical album names across artists', () => {
        const rows: ArtistSunburstRow[] = [
            {
                artist: 'Artist A',
                album: 'Greatest Hits',
                track: 'Song 1',
                minutes: 10,
                playCount: 3,
                trackUri: null,
            },
            {
                artist: 'Artist B',
                album: 'Greatest Hits',
                track: 'Song 2',
                minutes: 12,
                playCount: 4,
                trackUri: null,
            },
        ];

        const root = buildSunburstHierarchy(rows);

        expect(root.children).toHaveLength(2);
        expect(root.children![0].children![0].name).toBe('Greatest Hits');
        expect(root.children![1].children![0].name).toBe('Greatest Hits');
        expect(root.children![0].children![0].children![0].name).toBe('Song 1');
        expect(root.children![1].children![0].children![0].name).toBe('Song 2');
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
     * Google activity carries a link per entry, and the sunburst opens it from a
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
     * `name` is what the sunburst writes into the cross-filter, so it has to stay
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
        const root = buildSunburstHierarchy([
            { artist: 'A', album: 'X', track: 't1', minutes: 100, playCount: 1, trackUri: null },
            { artist: 'A', album: 'X', track: 't2', minutes: 50, playCount: 1, trackUri: null },
            { artist: 'B', album: 'Y', track: 't3', minutes: 30, playCount: 1, trackUri: null },
        ]);
        expect(nodeTotal(root)).toBe(180);
        expect(nodeTotal(root.children![0])).toBe(150);
    });
});

describe('bucketByDegree', () => {
    function leaf(name: string, value: number): SunburstNode {
        return { name, value, playCount: value };
    }

    it('folds children below ½/360 of their parent into an Other bucket', () => {
        // Parent total = 720 and the threshold is ½° → 720/360 × ½ = exactly 1.
        const tree: SunburstNode = {
            name: 'root',
            children: [
                { name: 'A', children: [leaf('a', 718)] },
                { name: 'B', children: [leaf('b', 1)] }, // 1 is not < 1 → kept
                { name: 'C', children: [leaf('c', 0.6)] }, // < 1 → folded
                { name: 'D', children: [leaf('d', 0.4)] }, // < 1 → folded
            ],
        };

        const bucketed = bucketByDegree(tree, 0);
        const names = bucketed.children!.map((c) => c.name);

        expect(names).toEqual(['A', 'B', 'Other artists']);
        const other = bucketed.children!.find((c) => c.name === 'Other artists')!;
        expect(other.isOther).toBe(true);
        expect(other.value).toBeCloseTo(1); // 0.6 + 0.4
        expect(other.playCount).toBeCloseTo(1);
        expect(other.children).toBeUndefined(); // leaf, not zoomable
    });

    it('uses a threshold relative to each parent (per displayed level)', () => {
        // Big's total = 720 → its album threshold (½°) is 720/360 × ½ = 1,
        // independent of the global total. The tiny album folds even though,
        // globally, it might be larger than another artist's whole catalogue.
        const tree: SunburstNode = {
            name: 'root',
            children: [
                {
                    name: 'Big',
                    children: [
                        { name: 'Hits', children: [leaf('h', 719.5)] },
                        { name: 'Rarity', children: [leaf('r', 0.5)] }, // < 720/360 × ½ = 1
                    ],
                },
                { name: 'Small', children: [{ name: 'OnlyAlbum', children: [leaf('s', 10)] }] },
            ],
        };

        const bucketed = bucketByDegree(tree, 0);
        const big = bucketed.children!.find((c) => c.name === 'Big')!;
        const bigChildren = big.children!.map((c) => c.name);
        expect(bigChildren).toContain('Hits');
        expect(bigChildren).toContain('Other albums');
        expect(bigChildren).not.toContain('Rarity');

        // 'Small' (total 10) survives at the artist level because the artist
        // threshold is root-total / 360 × ½ = 730 / 720 ≈ 1.01, and 10 > 1.01.
        expect(bucketed.children!.map((c) => c.name)).toContain('Small');
    });

    it('uses level-specific Other labels', () => {
        const make = (): SunburstNode => ({
            name: 'p',
            children: [
                { name: 'keep', children: [leaf('k', 720)] },
                { name: 'tiny', children: [leaf('t', 0.5)] },
            ],
        });
        expect(bucketByDegree(make(), 0).children!.some((c) => c.name === 'Other artists')).toBe(
            true
        );
        expect(bucketByDegree(make(), 1).children!.some((c) => c.name === 'Other albums')).toBe(
            true
        );
        expect(bucketByDegree(make(), 2).children!.some((c) => c.name === 'Other tracks')).toBe(
            true
        );
    });

    it('keeps everything when no child is below the threshold', () => {
        const tree: SunburstNode = {
            name: 'root',
            children: [
                { name: 'A', children: [leaf('a', 50)] },
                { name: 'B', children: [leaf('b', 50)] },
            ],
        };
        const bucketed = bucketByDegree(tree, 0);
        expect(bucketed.children!.map((c) => c.name)).toEqual(['A', 'B']);
        expect(bucketed.children!.some((c) => c.isOther)).toBe(false);
    });
});

describe('bucketByShare', () => {
    const tree: SunburstNode = {
        name: 'root',
        children: [
            { name: 'A', value: 9_990 },
            { name: 'B', value: 6 }, // 0.06% of the parent
            { name: 'C', value: 4 }, // 0.04%
        ],
    };

    it('folds only what falls under the given share', () => {
        const names = (minShare: number) =>
            bucketByShare(tree, minShare).children!.map((c) => c.name);
        // The sunburst's ½° (≈ 0.14%) folds both small ones…
        expect(names(0.5 / 360)).toEqual(['A', 'Other artists']);
        // …a finer threshold keeps one of them…
        expect(names(0.0005)).toEqual(['A', 'B', 'Other artists']);
        // …and a finer one still keeps everything.
        expect(names(0.0001)).toEqual(['A', 'B', 'C']);
    });

    it('is what bucketByDegree applies at ½°', () => {
        expect(bucketByShare(tree, 0.5 / 360)).toEqual(bucketByDegree(tree));
    });
    it('can name the bucket after what it folds', () => {
        const keyed: SunburstNode = {
            name: 'root',
            children: [
                { name: 'A', value: 9_990, filterKey: 'site' },
                { name: 'B', value: 10, filterKey: 'label' },
            ],
        };
        const named = bucketByShare(keyed, 0.01, 0, (folded, level) => {
            expect(level).toBe(0);
            return `Other ${folded.map((n) => n.filterKey).join('+')}`;
        });
        expect(named.children!.map((c) => c.name)).toEqual(['A', 'Other label']);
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
