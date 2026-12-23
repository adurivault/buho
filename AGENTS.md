# Buho — Project instructions

Buho is a web app for visualizing personal data exports (music streaming, films and series, location history, messages, Google activity, watch data, photos), **100% client-side**: no user data ever leaves the browser. This is the product's central promise — every contribution must respect it.

## Stack

All the code lives in `buho-app/`.

- **SvelteKit 3 + Svelte 5 (runes)**, adapter-static (static site, no data SSR)
- **DuckDB-WASM**: exports are loaded into in-memory tables (one per module), all aggregations happen in SQL in the browser
- **D3** for charts, Canvas 2D / WebGL for the dense ones, **MapLibre + deck.gl** for the maps
- **Tailwind 4**
- **Vitest + Testing Library**, tests colocated as `*.test.ts` (`*.headless.test.ts` run against real DuckDB)

## Vocabulary: sources and modules

Two concepts, never mixed:

- **Source** — an export Buho can read (`spotify`, `apple-music`, `deezer`, `lastfm`, `netflix`, `prime-video`, `apple-tv`, `google-timeline`, `google-activity`, `garmin`, `fitbit`, `oura`, `strava`, `messenger`, `instagram`, `whatsapp`, `apple-photos`…). Named after the service.
- **Module** — a dataset with its own table, route and sidebar entry (`listening`, `watching`, `positions`, `messages`, `activity`, `steps`, `health`, `photos`). Named after the data. One source can feed several modules (Garmin fills `steps`, `health` and `positions`) and one module can be fed by several sources.

Anything module-level — routes, stores, query files, tables, CSS tokens — is named after the module, never the company: `/positions`, `positionsQueries.ts`, `listeningFilterStore`, `--accent-listening`.

## Architecture (`buho-app/src/lib`)

Data flow: drop → `data/import/entries.ts` (files/ZIPs → entries, read as streams) → `data/sources/registry.ts` (each file goes to the source parser that claims it) → `data/import/runImport.ts` (stores the rows) → queries → components. `stores/dataStore.svelte.ts` drives it and owns the app state around it.

- `data/modules.ts`: `DATA_MODULES`, the app's spine — the sidebar and the /sources page render from it
- `data/sources/`: one folder per source, whose parser says which files are its own (`match`) and turns them into rows for any module (`parse`). Adding a source = one folder + one line in `registry.ts` + its entry in `catalog.ts` (its name, and the modules it fills). Text-based sources ship a small **invented** export in `<source>/fixtures/` — never a real one, and no real names, places or IPs in tests either
- `data/formats/`: decoders shared by sources (FIT, XLSX, CSV, ZIP and gzip, long JSON and text files read piece by piece)
- `data/import/session.ts`: the session file, every table in one `.buho` file the user downloads and drops back later
- `data/db/`: the DuckDB layer — `client.ts` (connection, `query<T>()`), `table.ts` (`defineTable`, and `insertRows`, the one append-with-dedupe path), one file per table, and `moduleTables.ts` (which tables a module has, and how a row says which export it came from). Where two exports tell the same thing, the table keeps both and flags the one to leave out; queries read the view without it (`plays`, `steps`, `positions`, `sleep`), never the table under it
- `data/queries/`: all SQL, per module, plus `calendarQueries` across modules
- `data/geo/`: zone attribution and the derived `position_days` table
- `calendar/`: what the cross-module calendar derives from `calendarQueries`. A record belongs to the calendar day of its stored wall-clock time (the `date` column every table has), the same day as on the module pages
- `explorer/`: the engine every Explorer runs on. `explorer.svelte.ts` holds one module's points, its dimensions, measures, filters and search, on top of the cross-filter; a page declares those and draws its own views inside `ExplorerShell`
- `guide/`: what the guides share. A module fed by several sources has one guide per source (`/<module>/guide/<source>`). `guides.ts` lists every guide there is (title, address, search metadata), `guide.svelte.ts` holds the period and the figures one reads; a page writes its prose inside `GuideShell`
- `viewer/`: `viewers.ts` holds the `/viewer/<source>` pages, one per export, for whoever already has the file: where to open it and what comes up. How to get it stays on `/sources/<source>`, what is in it in the guides. Adding a viewer = one entry
- `visualizations/`: the maths behind the charts, apart from the components that draw them. `d3/` has the chart factories, on the style of `d3/chart.ts`; `deckMap.svelte.ts` is the map every map with data on it starts from
- `components/`: guide sections, the Explorers' heavy visualizations, shared UI. `ModuleShell` is the layout of every module
- `utils/`: `dates.ts`, `format.ts` and `duration.ts` are the one place a date, a number or a length of time is turned into text
- `demo/`: the invented sample of each module, drawn from one made-up life so they agree with one another
- `export/`: charts to PNG / MP4 / GIF, encoded in the tab
- `stores/`: Svelte 5 stores (`.svelte.ts`). `reading.svelte.ts` is how a component reads a query: it reads again when its inputs change, drops a late answer, and says when a read failed

Each module has `/<module>/explore` (coordinated views with cross-filtering) and, for some, `/<module>/guide` (scrollable narration).

## Invariants

1. **No network egress of user data.** All processing stays in the browser.
2. **No persistence** of user data: no localStorage, sessionStorage, IndexedDB or cookies (enforced by ESLint). Adding any would be a product decision, not a technical one. The service worker only caches the app's own files, for offline use. The session file is a download the user asks for, not persistence: the app never writes or reads one by itself.
3. **SQL**: identifiers go through `validateIdentifier` (`db/client.ts`); values through prepared statements.
4. Displayed numbers use `toLocaleString()` with no locale, so tests must be locale-independent.
5. **Charts paint in tokens**, never colour literals: the `--chart-*` roles, a module's `--fill-*` (areas, bars) / `--peak-*` (dots, lines) / `--accent-*` (text, UI), and the categorical palette (`utils/dimensionColors.ts`). An element with `data-module="<id>"` sets `--module-accent`, `--module-soft`, `--module-fill` and `--module-peak` for its subtree; canvas reads them through `themeColors.ts`.

## Commands

```bash
cd buho-app
npm run dev      # Vite dev server
npm test         # full Vitest suite (test:unit / test:headless for one side)
npm run check    # svelte-check (types)
npm run lint     # ESLint
npm run format   # Prettier (CI runs format:check)
npm run build    # static build
npm run shots    # re-capture the explorer previews from the demo (Playwright)
```

## Conventions

- **English everywhere**: code, comments, identifiers, docs, commit messages, UI strings.
