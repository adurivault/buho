/**
 * What the messages Explorer's right half draws from the selected messages: the
 * ranking of conversations, and the stretch of one that is open for reading.
 */
import type { MessageBasePoint } from '#lib/data/queries/messagesQueries.ts';
import { topNSlices } from '#lib/explorer/crossfilter.ts';

/** Conversations listed: enough to scroll, not to drown. */
const RANKED = 60;
/** Past this many people in a group, the segments are thinner than a pixel. */
const PARTICIPANTS = 10;

/** One conversation's bar. */
export interface ContactRankRow {
    contact: string;
    /** Total for the active measure, both sides of the conversation. */
    messages: number;
    /** The part of that total written by the user. */
    sent: number;
    isGroup: boolean;
    /** Group threads only: what each of the others wrote, biggest first, the rest as "Other". */
    parts?: { sender: string; value: number }[];
}

/** The conversations holding most of `points`, each split between its people. */
export function rankContacts(
    points: Iterable<MessageBasePoint>,
    weight: (message: MessageBasePoint) => number
): ContactRankRow[] {
    const threads = new Map<
        string,
        { messages: number; sent: number; isGroup: boolean; senders: Map<string, number> }
    >();
    for (const point of points) {
        let thread = threads.get(point.fContact);
        if (!thread) {
            thread = { messages: 0, sent: 0, isGroup: point.isGroup, senders: new Map() };
            threads.set(point.fContact, thread);
        }
        const amount = weight(point);
        thread.messages += amount;
        if (point.fDirection === 'Sent') thread.sent += amount;
        else thread.senders.set(point.fSender, (thread.senders.get(point.fSender) ?? 0) + amount);
    }
    return [...threads]
        .sort(([, a], [, b]) => b.messages - a.messages)
        .slice(0, RANKED)
        .map(([contact, { senders, ...thread }]) => ({
            contact,
            ...thread,
            parts: thread.isGroup
                ? topNSlices(senders, PARTICIPANTS).map(({ value, amount }) => ({
                      sender: value,
                      value: amount,
                  }))
                : undefined,
        }));
}

/** Where a thread is open: around which message, and how far on each side. */
export interface ReaderSpot {
    /** The message it opens on; null for the end of the thread. */
    focus: number | null;
    before: number;
    after: number;
}

/** The stretch of a thread to show, and what surrounds it. */
export interface ThreadExcerpt {
    messages: MessageBasePoint[];
    /** How many come after the ones shown. */
    later: number;
    /** Every message a search found in the thread, shown or not. */
    hits: number[];
    /** The message actually opened on, if any. */
    focus: number | null;
}

/**
 * The part of a thread around `spot`. During a search it opens on the latest
 * match unless told otherwise, and so does a focus the filters have since
 * excluded; without one, on its end.
 */
export function readThread(thread: MessageBasePoint[], spot: ReaderSpot): ThreadExcerpt {
    const hits = thread.filter(({ searchTerm }) => searchTerm !== '').map((p) => p.msgIndex);
    const indexOf = (id: number | null | undefined) =>
        id == null ? -1 : thread.findIndex(({ msgIndex }) => msgIndex === id);
    let at = indexOf(spot.focus);
    if (at === -1) at = indexOf(hits.at(-1));

    const start = Math.max(0, (at === -1 ? thread.length : at) - spot.before);
    const end = at === -1 ? thread.length : Math.min(thread.length, at + 1 + spot.after);
    return {
        messages: thread.slice(start, end),
        later: thread.length - end,
        hits,
        focus: at === -1 ? null : thread[at].msgIndex,
    };
}
