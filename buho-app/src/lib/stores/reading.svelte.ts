import { untrack } from 'svelte';

interface ReadingConfig<T> {
    /** What the value is before anything is read, and when there is nothing to read. */
    empty: T;
    /**
     * What to read, named: a new name reads again, null reads nothing and goes
     * back to `empty`. The only part that is watched, so it holds whatever the
     * read depends on.
     */
    wanted: () => string | null;
    read: () => Promise<T>;
    /** Milliseconds to wait before a read, for one that follows typing. */
    delay?: () => number;
}

/**
 * Something read from the tables, read again when what it depends on changes.
 *
 * The last value stays while the next is on its way, so a figure does not
 * blink; and a slow read never lands on top of a later one. To be created while
 * a component is being set up: it lives as long as the component does.
 */
export class Reading<T> {
    /** What was read last. Settable, for a value the reader can draw again. */
    value = $state.raw() as T;
    /** Whether the read under way, or the last one, went wrong. */
    failed = $state(false);

    constructor({ empty, wanted, read, delay }: ReadingConfig<T>) {
        this.value = empty;
        /** The read under way or done, by its name. */
        let current: string | null = null;

        const start = async (name: string) => {
            current = name;
            this.failed = false;
            try {
                const value = await read();
                if (current === name) this.value = value;
            } catch (error) {
                if (current !== name) return;
                console.error('Failed to read a figure:', error);
                this.failed = true;
            }
        };

        $effect(() => {
            const name = wanted();
            if (name === current) return;
            if (name === null) {
                current = null;
                this.value = empty;
                this.failed = false;
                return;
            }
            const wait = untrack(() => delay?.() ?? 0);
            if (wait === 0) {
                untrack(() => void start(name));
                return;
            }
            const timer = setTimeout(() => void start(name), wait);
            return () => clearTimeout(timer);
        });
    }
}
