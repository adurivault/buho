/**
 * What the messages Explorer's right half draws from the selected messages: each
 * conversation's timeline, and the stretch of one that is open for reading.
 */
import type { MessageBasePoint } from '#lib/data/queries/messagesQueries.ts';
import { topNSlices } from '#lib/explorer/crossfilter.ts';
import { bucketFinder, type TimeBuckets } from './timeBuckets';

/** Conversations listed, the biggest ones: enough to scroll, not to drown. */
const LISTED = 100;
/** People named in a group before the rest is folded into "Other". */
const PEOPLE = 5;

/** One conversation, summed up over the selected messages. */
export interface ConversationRow {
    contact: string;
    /** Total for the active measure, both sides of the conversation. */
    total: number;
    /** The part of that total written by the user. */
    sent: number;
    isGroup: boolean;
    /** The days of its first and last messages, in epoch ms read as UTC. */
    first: number;
    last: number;
    /** What each time bucket holds of the total. */
    amounts: number[];
    /** Groups only: what each of the others wrote, biggest first, the rest as "Other". */
    people?: { sender: string; value: number }[];
}

export interface ConversationTimelines {
    /** The biggest conversations, biggest first. */
    rows: ConversationRow[];
    /** How many there are, listed or not. */
    count: number;
    /** The most any listed conversation holds in one bucket: the top of their shared scale. */
    peak: number;
}

/** The conversations holding most of `points`, each spread over `buckets`. */
export function conversationTimelines(
    points: Iterable<MessageBasePoint>,
    weight: (message: MessageBasePoint) => number,
    buckets: TimeBuckets
): ConversationTimelines {
    const bucketOf = bucketFinder(buckets);
    const width = buckets.edges.length - 1;
    const threads = new Map<
        string,
        Omit<ConversationRow, 'contact' | 'people'> & { senders: Map<string, number> }
    >();
    for (const point of points) {
        let thread = threads.get(point.fContact);
        if (!thread) {
            thread = {
                total: 0,
                sent: 0,
                isGroup: point.isGroup,
                first: point.x,
                last: point.x,
                amounts: new Array<number>(width).fill(0),
                senders: new Map(),
            };
            threads.set(point.fContact, thread);
        }
        const amount = weight(point);
        thread.total += amount;
        if (point.x < thread.first) thread.first = point.x;
        if (point.x > thread.last) thread.last = point.x;
        const bucket = bucketOf(point.x);
        if (bucket !== -1) thread.amounts[bucket] += amount;
        if (point.fDirection === 'Sent') thread.sent += amount;
        else thread.senders.set(point.fSender, (thread.senders.get(point.fSender) ?? 0) + amount);
    }
    const rows = [...threads]
        .sort(([, a], [, b]) => b.total - a.total)
        .slice(0, LISTED)
        .map(([contact, { senders, ...thread }]) => ({
            contact,
            ...thread,
            people: thread.isGroup
                ? topNSlices(senders, PEOPLE).map(({ value, amount }) => ({
                      sender: value,
                      value: amount,
                  }))
                : undefined,
        }));
    const peak = rows.reduce((max, { amounts }) => Math.max(max, ...amounts), 0);
    return { rows, count: threads.size, peak };
}

export type ConversationOrder = 'biggest' | 'oldest' | 'latest';

/** The rows in another order; the bigger conversation first where two tie. */
export function orderConversations(
    rows: ConversationRow[],
    order: ConversationOrder
): ConversationRow[] {
    if (order === 'biggest') return rows;
    return rows.toSorted((a, b) => (order === 'oldest' ? a.first - b.first : b.last - a.last));
}

/** A stretch of a timeline in one shade: from bucket `from` up to `to`, at `level`. */
export interface TimelineRun {
    from: number;
    to: number;
    /** 1 for the palest shade. */
    level: number;
}

/**
 * A timeline as runs of equal shade, the empty buckets left out. The shade
 * follows the square root of the amount: a conversation of a few messages a
 * month still shows beside one of a thousand.
 */
export function timelineRuns(amounts: number[], peak: number, levels: number): TimelineRun[] {
    const runs: TimelineRun[] = [];
    amounts.forEach((amount, i) => {
        if (amount <= 0) return;
        const level = Math.max(1, Math.ceil(Math.sqrt(amount / peak) * levels));
        const previous = runs.at(-1);
        if (previous?.to === i && previous.level === level) previous.to = i + 1;
        else runs.push({ from: i, to: i + 1, level });
    });
    return runs;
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
