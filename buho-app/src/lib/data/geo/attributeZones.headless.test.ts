// Headless end-to-end test of the geo-attribution SQL. DuckDB-WASM's worker
// bundle can't run in JSDOM, but the `duckdb-node-blocking` bundle runs the same
// wasm core (+ the real `spatial` extension) synchronously in Node. We feed a
// synthetic "leaf" geo_zones layer + cities + user points and assert the exact
// SQL from attributionSql.ts (shared with the runtime) attributes them correctly.
import { describe, it, expect, beforeAll } from 'vitest';
import { scalar, useHeadlessEngine } from '../db/headless.testutil';
import { query } from '../db';
import { buildSetupStatements, attributionBatchSql, FINALIZE_STATEMENTS } from './attributionSql';

useHeadlessEngine();
beforeAll(async () => {
    await query('LOAD spatial');

    // Leaf layer: each polygon = finest unit, hierarchy in columns. A Paris
    // arrondissement leaf, a Rhône department leaf, a Madrid region leaf, a rural
    // FR department leaf, and one ocean leaf.
    await query(`CREATE TABLE geo_zones (level VARCHAR, country_code VARCHAR, country VARCHAR,
        region VARCHAR, department VARCHAR, arrondissement VARCHAR, geom GEOMETRY)`);
    await query(`INSERT INTO geo_zones VALUES
      ('arrondissement','FRA','France','Île-de-France','Paris','Paris 4e Arrondissement',
        ST_GeomFromText('POLYGON((2.2 48.8, 2.5 48.8, 2.5 48.9, 2.2 48.9, 2.2 48.8))')),
      ('department','FRA','France','Auvergne-Rhône-Alpes','Rhône',NULL,
        ST_GeomFromText('POLYGON((4.7 45.7, 5.0 45.7, 5.0 45.9, 4.7 45.9, 4.7 45.7))')),
      ('department','FRA','France','Occitanie','Tarn-et-Garonne',NULL,
        ST_GeomFromText('POLYGON((0.5 43.5, 1.5 43.5, 1.5 44.5, 0.5 44.5, 0.5 43.5))')),
      ('region','ESP','Spain','Madrid',NULL,NULL,
        ST_GeomFromText('POLYGON((-4 40, -3 40, -3 41, -4 41, -4 40))')),
      ('ocean','OCEAN','Test Sea',NULL,NULL,NULL,
        ST_GeomFromText('POLYGON((-1 -1, 0 -1, 0 0, -1 0, -1 -1))')),
      ('country','WST','Westland',NULL,NULL,NULL,
        ST_GeomFromText('POLYGON((19.9 9.9, 20.0002 9.9, 20.0002 10.1, 19.9 10.1, 19.9 9.9))')),
      ('country','EST','Eastland',NULL,NULL,NULL,
        ST_GeomFromText('POLYGON((20.0002 9.9, 20.1 9.9, 20.1 10.1, 20.0002 10.1, 20.0002 9.9))'))`);

    await query(
        `CREATE TABLE geo_cities (name VARCHAR, country_code VARCHAR, population INTEGER, geom GEOMETRY)`
    );
    await query(`INSERT INTO geo_cities VALUES
      ('Paris','FRA',2100000, ST_Point(2.3522,48.8566)),
      ('Lyon','FRA',500000,  ST_Point(4.8400,45.7600)),
      ('Madrid','ESP',3200000, ST_Point(-3.7038,40.4168)),
      ('Westford','WST',50000, ST_Point(19.95,10.0)),
      ('Eastby','EST',50000, ST_Point(20.05,10.0))`);

    await query(
        `CREATE TABLE location_segments (lat DOUBLE, lon DOUBLE, place_id VARCHAR, label VARCHAR)`
    );
    await query(`INSERT INTO location_segments VALUES
      (48.8566, 2.3522, 'p1', 'paris'),
      (45.7600, 4.8400, 'p2', 'lyon'),
      (40.4168,-3.7038, 'p3', 'madrid'),
      (40.5000,-2.9700, NULL, 'coastal'),
      (-0.5000,-0.5000, NULL, 'ocean'),
      (44.0000, 1.0000, NULL, 'rural'),
      (60.0000,60.0000, NULL, 'nowhere'),
      (10.0000,20.0001, NULL, 'west-of-border'),
      (10.0000,20.0004, NULL, 'east-of-border')`);

    // Batch size 2 forces the 9 positions across multiple batches, so the test
    // also proves the per-batch resolution unions back to the same result.
    for (const sql of buildSetupStatements(2)) await query(sql);
    const batchCount = await scalar('SELECT COALESCE(max(batch) + 1, 0) AS n FROM loc');
    for (let b = 0; b < batchCount; b++) await query(attributionBatchSql(b));
    for (const sql of FINALIZE_STATEMENTS) await query(sql);
});

async function row(label: string) {
    const [found] = await query<Record<string, unknown>>(
        `SELECT * FROM location_segments WHERE label = '${label}'`
    );
    return found;
}

describe('geo attribution (headless DuckDB spatial, leaf model)', () => {
    it('reads the full hierarchy from an arrondissement leaf', async () => {
        const r = await row('paris');
        expect(r.country).toBe('France');
        expect(r.region).toBe('Île-de-France');
        expect(r.department).toBe('Paris');
        expect(r.arrondissement).toBe('Paris 4e Arrondissement');
        expect(r.nearestCity).toBe('Paris');
    });

    it('reads a department leaf (no arrondissement)', async () => {
        const r = await row('lyon');
        expect(r.country).toBe('France');
        expect(r.region).toBe('Auvergne-Rhône-Alpes');
        expect(r.department).toBe('Rhône');
        expect(r.arrondissement).toBeNull();
        expect(r.nearestCity).toBe('Lyon');
    });

    it('reads a foreign region leaf (department null)', async () => {
        const r = await row('madrid');
        expect(r.country).toBe('Spain');
        expect(r.region).toBe('Madrid');
        expect(r.department).toBeNull();
        expect(r.nearestCity).toBe('Madrid');
    });

    it('coastal buffer: a point just offshore inherits the nearest leaf', async () => {
        const r = await row('coastal');
        expect(r.country).toBe('Spain');
        expect(r.region).toBe('Madrid');
    });

    it('ocean fallback: country = sea name, no region', async () => {
        const r = await row('ocean');
        expect(r.country).toBe('Test Sea');
        expect(r.region).toBeNull();
        expect(r.nearestCity).toBeNull();
    });

    it('applies the 30 km guard: rural FR gets the zone but no city', async () => {
        const r = await row('rural');
        expect(r.country).toBe('France');
        expect(r.department).toBe('Tarn-et-Garonne');
        expect(r.nearestCity).toBeNull();
    });

    it('leaves a point in no leaf fully null', async () => {
        const r = await row('nowhere');
        expect(r.country).toBeNull();
        expect(r.nearestCity).toBeNull();
    });

    it("resolves the city per grid cell, but within each position's own country", async () => {
        // ~30 m apart, so the same city-grid cell, either side of a border.
        expect((await row('west-of-border')).country).toBe('Westland');
        expect((await row('west-of-border')).nearestCity).toBe('Westford');
        expect((await row('east-of-border')).country).toBe('Eastland');
        expect((await row('east-of-border')).nearestCity).toBe('Eastby');
    });

    it('rebuilds the segments without adding or losing a row', async () => {
        expect(await scalar('SELECT count(*) AS n FROM location_segments')).toBe(9);
    });

    it('keeps original lat/lon intact (rounding is only a join key)', async () => {
        const r = await row('paris');
        expect(r.lat).toBe(48.8566);
        expect(r.lon).toBe(2.3522);
    });
});
