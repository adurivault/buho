import type { MessageRow, ParsedThread, RawMessageThread } from '#lib/types/messages.ts';
import { buildMessageRows } from '../../import/buildRows';
import { normalizedJsonParser, parseNormalizedThread } from './parser';

/** Conversations through the parser and the row builder, as an import takes them. Test-only. */
export function rowsFromThreads(threads: RawMessageThread[]): MessageRow[] {
    const parsed = threads
        .map((thread) => parseNormalizedThread(thread))
        .filter((thread): thread is ParsedThread => thread !== null);
    return buildMessageRows(
        parsed.map((thread) => ({ ...thread, sourceId: normalizedJsonParser.id }))
    );
}
