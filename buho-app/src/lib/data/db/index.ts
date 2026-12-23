/**
 * The DuckDB layer: one in-memory database, one table per module.
 *
 * `client.ts` owns the connection and the generic helpers, `table.ts` how a table
 * is declared and filled, `moduleTables.ts` which of them each module's imports go
 * to, and each other file declares the tables of one module.
 * Everything is re-exported here so callers import from `#lib/data/db/index.ts`.
 */
export * from './client';
export * from './table';
export * from './plays';
export * from './viewings';
export * from './positions';
export * from './steps';
export * from './health';
export * from './sleep';
export * from './messages';
export * from './activity';
export * from './photos';
export * from './moduleTables';
