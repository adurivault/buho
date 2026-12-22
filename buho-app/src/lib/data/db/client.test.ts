import { describe, it, expect, vi } from 'vitest';

// jsdom has neither a Worker nor the WebAssembly one would run.
global.Worker = class {} as unknown as typeof Worker;

vi.mock('@duckdb/duckdb-wasm', () => ({
    selectBundle: vi.fn().mockResolvedValue({ mainModule: 'wasm', mainWorker: 'worker' }),
    ConsoleLogger: vi.fn(),
    AsyncDuckDB: vi.fn(),
}));

/**
 * The boot is started by whichever comes first — a warm-up on a drag, the
 * import, the sample — and the others arrive while it is still downloading.
 * Each test gets a module of its own, since the boot is module state.
 */
describe('Shared engine boot', () => {
    async function freshClient(instantiate: () => Promise<void> = async () => {}) {
        vi.resetModules();
        const duckdb = await import('@duckdb/duckdb-wasm');
        const AsyncDuckDB = vi.mocked(duckdb.AsyncDuckDB);
        AsyncDuckDB.mockClear();
        AsyncDuckDB.mockImplementation(function () {
            return {
                instantiate: vi.fn(instantiate),
                open: vi.fn(),
                connect: vi.fn().mockResolvedValue({ query: vi.fn() }),
            } as never;
        });
        return { client: await import('./client'), AsyncDuckDB };
    }

    it('boots once, however many callers ask at the same time', async () => {
        const { client, AsyncDuckDB } = await freshClient();

        client.warmUpDuckDB();
        await Promise.all([client.initDuckDB(), client.initDuckDB()]);

        expect(AsyncDuckDB).toHaveBeenCalledTimes(1);
        expect(client.isReady()).toBe(true);
    });

    it('lets nobody through while the engine is still downloading', async () => {
        let finish: (() => void) | undefined;
        const { client } = await freshClient(
            () => new Promise<void>((resolve) => (finish = resolve))
        );

        client.warmUpDuckDB();
        let through = false;
        const needed = client.initDuckDB().then(() => (through = true));
        await vi.waitFor(() => expect(finish).toBeDefined());

        expect(through).toBe(false);
        expect(client.isReady()).toBe(false);

        finish!();
        await needed;
        expect(client.isReady()).toBe(true);
    });

    it('tries again after a failed boot', async () => {
        const instantiate = vi
            .fn<() => Promise<void>>()
            .mockRejectedValueOnce(new Error('no wasm'))
            .mockResolvedValue(undefined);
        const { client, AsyncDuckDB } = await freshClient(instantiate);

        await expect(client.initDuckDB()).rejects.toThrow('no wasm');
        await expect(client.initDuckDB()).resolves.toBeUndefined();

        expect(AsyncDuckDB).toHaveBeenCalledTimes(2);
        expect(client.isReady()).toBe(true);
    });

    it('keeps a failed warm-up quiet, for the caller that needs the engine to report', async () => {
        const { client } = await freshClient(() => Promise.reject(new Error('no wasm')));

        expect(() => client.warmUpDuckDB()).not.toThrow();
        await expect(client.initDuckDB()).rejects.toThrow('no wasm');
    });
});
