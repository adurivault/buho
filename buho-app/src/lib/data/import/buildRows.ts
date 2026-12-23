import { localTimestamp } from '#lib/utils/dates.ts';
import type { MessageRow, Network, ParsedMessage, ParsedThread } from '#lib/types/messages.ts';
import { countEmoji, countWords } from './text';

/** A gap this long or longer opens a new conversation session. */
const SESSION_GAP_SECONDS = 6 * 3600;
/** Below this, a same-sender follow-up is one thought split in two, not a relance. */
const DOUBLE_TEXT_SECONDS = 300;

/**
 * Separator between the reaction emojis of one message. A comma never appears in
 * a reaction, so SQL can split the column back into individual emojis.
 */
export const REACTION_SEPARATOR = ',';

/** The most frequent of `names`, or null when there is none. */
function mostFrequent(names: Iterable<string>): string | null {
    const counts = new Map<string, number>();
    for (const name of names) counts.set(name, (counts.get(name) ?? 0) + 1);
    let best: string | null = null;
    for (const [name, count] of counts) {
        if (best === null || count > counts.get(best)!) best = name;
    }
    return best;
}

/** The person a conversation of two is named after: never the owner. */
const namesake = (thread: ParsedThread): string | null =>
    !thread.isGroup && thread.participants.includes(thread.threadName) ? thread.threadName : null;

/**
 * Who the export belongs to when nothing says so: the participant that appears in
 * the most threads, and of those tied, the one who sent the most messages.
 *
 * A guess, and wrong for a lone group whose loudest member is somebody else. The
 * reader can say who they are instead (see `queries/owner.ts`).
 */
function voteForOwner(threads: ParsedThread[]): string | null {
    const threadCounts = new Map<string, number>();
    const sentCounts = new Map<string, number>();

    for (const thread of threads) {
        const other = namesake(thread);
        // A sender that never made the participant list still counts: some exports
        // have no participant list at all.
        for (const name of new Set(thread.participants)) {
            if (name !== other) threadCounts.set(name, (threadCounts.get(name) ?? 0) + 1);
        }
        for (const { sender } of thread.messages) {
            if (sender === other) continue;
            if (!threadCounts.has(sender)) threadCounts.set(sender, 0);
            sentCounts.set(sender, (sentCounts.get(sender) ?? 0) + 1);
        }
    }

    let best: string | null = null;
    let bestThreads = -1;
    let bestSent = -1;
    for (const [name, threadCount] of threadCounts) {
        const sent = sentCounts.get(name) ?? 0;
        if (threadCount > bestThreads || (threadCount === bestThreads && sent > bestSent)) {
            best = name;
            bestThreads = threadCount;
            bestSent = sent;
        }
    }
    return best;
}

/**
 * The owner's names in the threads of one export, by the surest sign it gives.
 *
 *   1. The export says outright (`self`).
 *   2. A conversation of two is named after the other one, so the owner is
 *      whoever is left. Who writes the most says nothing: it is often the other.
 *   3. The names already known to be the owner's on this service, from what is
 *      loaded or because the reader said so.
 *   4. A vote.
 *
 * This runs **per export**, never across: your Facebook display name and your
 * WhatsApp name are different strings for the same person, and a global vote
 * would elect whichever service you imported more of.
 */
function ownersOf(threads: ParsedThread[], known: string[]): string[] {
    const declared = threads.find((thread) => thread.self)?.self;
    if (declared) return [declared];

    const others = new Set(threads.map(namesake));
    const speakers = new Set(
        threads.flatMap(({ participants, messages }) => [
            ...participants,
            ...messages.map((message) => message.sender),
        ])
    );
    const recognised = known.filter((name) => speakers.has(name) && !others.has(name));

    const left = mostFrequent(
        threads
            .filter((thread) => namesake(thread) !== null && thread.participants.length === 2)
            .map((thread) => thread.participants.find((name) => name !== thread.threadName)!)
    );
    if (left !== null) return [left, ...recognised];
    if (recognised.length > 0) return recognised;

    const elected = voteForOwner(threads);
    return elected === null ? [] : [elected];
}

/**
 * Turn parsed threads into table rows, deriving each message's conversational
 * context: the gap to the previous message, the reply delay when the speaker
 * actually changed, whether it is a relance (`isDoubleText`), and which
 * conversation session it belongs to.
 *
 * This is deliberately the *only* place those columns are computed. A session
 * and a reply delay have to mean the same thing on WhatsApp as on Messenger,
 * which they wouldn't for long if each parser derived its own.
 *
 * Messages without a usable timestamp are dropped; threads are walked in
 * chronological order regardless of the order the export listed them in.
 */
export function buildMessageRows(
    threads: ParsedThread[],
    /** The names already known to be the owner's, by service. */
    known: ReadonlyMap<string, string[]> = new Map()
): MessageRow[] {
    // Grouped by export, not just by service: Meta's standard download and its
    // secure-storage download are both Messenger, yet each spells the owner's
    // name its own way. Voting across both would elect one and mislabel every
    // message of the other as "received".
    const byGroup = new Map<string, ParsedThread[]>();
    for (const thread of threads) {
        const key = `${thread.network}\u0000${thread.sourceId}`;
        const list = byGroup.get(key);
        if (list) list.push(thread);
        else byGroup.set(key, [thread]);
    }

    /**
     * Every name that turned out to be the user, by service: direction is judged
     * against all of a service's, whichever of its exports they came from.
     */
    const owners = new Map<Network, Set<string>>();

    for (const groupThreads of byGroup.values()) {
        const { network } = groupThreads[0];
        const selves = owners.get(network) ?? new Set();
        for (const name of ownersOf(groupThreads, known.get(network) ?? [])) selves.add(name);
        owners.set(network, selves);
    }

    const rows: MessageRow[] = [];

    for (const groupThreads of byGroup.values()) {
        const selves = owners.get(groupThreads[0].network)!;
        for (const thread of groupThreads) {
            const contact = thread.isGroup
                ? thread.threadName
                : (thread.participants.find((p) => !selves.has(p)) ?? thread.threadName);

            const ordered = thread.messages
                .filter((m) => Number.isFinite(m.timestampMs))
                .sort((a, b) => a.timestampMs - b.timestampMs);

            let previousMs: number | null = null;
            let previousSender: string | null = null;
            let sessionId = 0;

            for (const message of ordered) {
                const gapSeconds =
                    previousMs === null
                        ? null
                        : Math.max(0, (message.timestampMs - previousMs) / 1000);
                const senderChanged = previousSender !== null && previousSender !== message.sender;
                const isSessionStart = gapSeconds === null || gapSeconds >= SESSION_GAP_SECONDS;
                if (isSessionStart) sessionId += 1;

                rows.push(
                    buildRow(thread.network, thread, contact, message, selves, {
                        gapSeconds,
                        replyDelaySeconds: senderChanged ? gapSeconds : null,
                        isDoubleText:
                            previousSender === message.sender &&
                            gapSeconds !== null &&
                            gapSeconds > DOUBLE_TEXT_SECONDS,
                        sessionId,
                        isSessionStart,
                    })
                );

                previousMs = message.timestampMs;
                previousSender = message.sender;
            }
        }
    }

    return rows;
}

interface DerivedContext {
    gapSeconds: number | null;
    replyDelaySeconds: number | null;
    isDoubleText: boolean;
    sessionId: number;
    isSessionStart: boolean;
}

function buildRow(
    network: Network,
    thread: ParsedThread,
    contact: string,
    message: ParsedMessage,
    selves: Set<string>,
    derived: DerivedContext
): MessageRow {
    const timestamp = localTimestamp(new Date(message.timestampMs));
    return {
        network,
        timestamp,
        date: timestamp.slice(0, 10),
        thread: thread.threadName,
        contact,
        isGroup: thread.isGroup,
        sender: message.sender,
        direction: selves.has(message.sender) ? 'sent' : 'received',
        msgType: message.kind,
        mediaKind: message.mediaKind,
        text: message.text,
        charCount: message.text.length,
        wordCount: countWords(message.text),
        emojiCount: countEmoji(message.text),
        hasQuestion: message.text.includes('?'),
        reactionCount: message.reactions.length,
        reactions: message.reactions.join(REACTION_SEPARATOR),
        isUnsent: message.isUnsent,
        ...derived,
    };
}
