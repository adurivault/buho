<script lang="ts">
    import type { RecordLine } from '#lib/visualizations/jsonListing.ts';

    /**
     * Part of an export as the file spells it, one line per row, with a few
     * words beside each line saying what it holds.
     *
     * Code and notes sit in two columns of one grid, so every note stays level
     * with its line however long the line is. Read down the left column alone
     * and it is valid JSON, brackets and commas included, to hold up against
     * the file on the reader's disk.
     *
     * A database row is printed the way `sqlite3 -line` prints one instead:
     * `COLUMN = value`, the names padded to one width so the values line up,
     * and a line without a key naming the table the columns under it are in.
     */
    interface Props {
        lines: RecordLine[];
        /** The listing's accessible name. */
        label: string;
        /** How a line spells its key and value: a JSON member, or a column of a row. */
        syntax?: 'json' | 'sqlite';
    }

    let { lines, label, syntax = 'json' }: Props = $props();

    /** Two spaces a level. */
    const indentOf = (line: RecordLine) => '  '.repeat(line.indent ?? 0);

    /** The longest column name, which every other is padded to. */
    const keyWidth = $derived(Math.max(0, ...lines.map((line) => line.key?.length ?? 0)));

    const keyText = (key: string) => (syntax === 'sqlite' ? key.padEnd(keyWidth) : `"${key}"`);
    const separator = $derived(syntax === 'sqlite' ? ' = ' : ': ');
</script>

<div class="frame">
    <div class="listing" class:sqlite={syntax === 'sqlite'} role="group" aria-label={label}>
        {#each lines as line, index (index)}
            <!-- The separator is an expression, not text: Svelte trims the
             whitespace at the edges of a block, and the space would go. -->
            <code class="code" class:muted={line.muted}>
                {indentOf(line)}{#if line.key !== undefined}<span class="key">
                        {keyText(line.key)}
                    </span>{/if}{line.key !== undefined ? separator : ''}<span
                    class="value {line.tone ?? 'bracket'}"
                >
                    {line.value}
                </span>{line.comma && syntax === 'json' ? ',' : ''}
            </code>
            <span class="note" class:muted={line.muted}>
                {#if line.badge}<span class="badge {line.badgeTone ?? 'muted'}">
                        {line.badge}
                    </span>{/if}{line.note ?? ''}
            </span>
        {/each}
    </div>
</div>

<style>
    .listing {
        display: grid;
        grid-template-columns: max-content minmax(14rem, 1fr);
        column-gap: 2rem;
        padding: 1rem 1.25rem;
        overflow-x: auto;
        border: 1px solid hsl(var(--border));
        border-radius: var(--radius-lg);
        background: hsl(var(--card));
        font-size: var(--text-small);
        line-height: 1.7;
    }

    .listing .code {
        padding: 0;
        background: none;
        font-family: var(--font-mono);
        font-size: inherit;
        white-space: pre;
        color: hsl(var(--foreground));
    }

    .note {
        min-width: 0;
        overflow: hidden;
        white-space: nowrap;
        text-overflow: ellipsis;
        color: hsl(var(--muted-foreground));
    }

    .key {
        color: hsl(var(--foreground));
    }

    .value.string {
        color: var(--module-accent);
    }

    .value.number {
        font-weight: 600;
    }

    .value.plain {
        color: hsl(var(--foreground));
    }

    .value.boolean,
    .value.null,
    .value.bracket {
        color: hsl(var(--muted-foreground));
    }

    .listing .code.muted {
        opacity: 0.45;
    }

    .note.muted {
        font-style: italic;
    }

    .badge {
        display: inline-block;
        margin-right: 0.5rem;
        padding: 0 0.4rem;
        border-radius: var(--radius-pill);
        font-size: var(--text-label);
        font-style: normal;
        font-weight: 600;
        line-height: 1.5;
        vertical-align: 0.05em;
    }

    .badge.accent {
        background: var(--module-soft);
        color: var(--module-accent);
        box-shadow: inset 0 0 0 1px var(--module-fill);
    }

    .badge.muted {
        color: hsl(var(--muted-foreground));
        box-shadow: inset 0 0 0 1px hsl(var(--border-strong));
    }

    /* The width the listing has, not the window's, decides where the notes go. */
    .frame {
        container-type: inline-size;
    }

    /* A row's notes wrap rather than cut off: a few take two lines, and the
       row grows with them. Only when the listing is too narrow for two
       columns do the notes go under their lines, as on a phone. */
    .sqlite .note {
        white-space: normal;
        line-height: 1.45;
        padding: 0.15rem 0;
    }

    @container (max-width: 36rem) {
        .listing.sqlite {
            grid-template-columns: minmax(0, 1fr);
        }

        .sqlite .note {
            padding-left: 4ch;
            margin-bottom: 0.2rem;
            font-size: var(--text-label);
            line-height: 1.4;
        }

        .sqlite .note:empty {
            display: none;
        }
    }

    /* On a phone the note goes under its line rather than beside it. */
    @media (max-width: 640px) {
        .listing {
            grid-template-columns: minmax(0, 1fr);
            padding: 0.85rem 1rem;
        }

        .note {
            padding-left: 2ch;
            margin-bottom: 0.2rem;
            white-space: normal;
            font-size: var(--text-label);
            line-height: 1.4;
        }

        .note:empty {
            display: none;
        }
    }
</style>
