import { MESSAGES_TABLE, query, tableExists } from '#lib/data/db/index.ts';
import type { Network } from '#lib/types/messages.ts';

/**
 * Which of the names in the conversations are the reader's own.
 *
 * A message is "sent" or "received" depending on it, and several services export
 * their conversations without saying whose they are. The import works it out
 * (see `ownersOf` in import/buildRows.ts) and can be wrong; this is how the
 * reader sees what it settled on, and corrects it.
 */

/** The services whose exports do not say. The others name their owner outright. */
export const OWNER_IS_GUESSED: ReadonlySet<Network> = new Set([
    'whatsapp',
    'messenger',
    'instagram',
]);

const { table } = MESSAGES_TABLE;

/** The names taken for the reader's own, by service. */
export async function getOwners(): Promise<Map<string, string[]>> {
    const owners = new Map<string, string[]>();
    if (!(await tableExists(table))) return owners;
    const rows = await query<{ network: string; sender: string }>(
        `SELECT network, sender FROM ${table}
         WHERE direction = 'sent'
         GROUP BY ALL ORDER BY network, count(*) DESC, sender`
    );
    for (const { network, sender } of rows) {
        owners.set(network, [...(owners.get(network) ?? []), sender]);
    }
    return owners;
}

/** Someone who wrote on a service, and in how many of its conversations. */
export interface Correspondent {
    name: string;
    threads: number;
    messages: number;
}

/** Everyone who wrote on a service, those in the most conversations first. */
export async function getCorrespondents(network: Network): Promise<Correspondent[]> {
    return query<Correspondent>(
        `SELECT
            sender AS name,
            count(DISTINCT thread)::INTEGER AS threads,
            count(*)::INTEGER AS messages
         FROM ${table}
         WHERE network = ?
         GROUP BY sender
         ORDER BY threads DESC, messages DESC, name`,
        [network]
    );
}

/**
 * Say which names are the reader's own on a service.
 *
 * Two columns follow from it: which messages were sent, and who a conversation
 * of two is with. The rest of a message's context (reply delays, sessions) is
 * about who speaks after whom, whoever they are.
 */
export async function setOwner(network: Network, names: string[]): Promise<void> {
    if (names.length === 0) throw new Error('The owner needs a name');
    const mine = names.map(() => '?').join(', ');
    await query(
        `UPDATE ${table}
         SET direction = CASE WHEN sender IN (${mine}) THEN 'sent' ELSE 'received' END
         WHERE network = ?`,
        [...names, network]
    );
    await query(
        `UPDATE ${table} AS message
         SET contact = other.name
         FROM (
            SELECT thread, coalesce(mode(sender) FILTER (WHERE direction = 'received'), thread) AS name
            FROM ${table}
            WHERE network = ? AND NOT is_group
            GROUP BY thread
         ) AS other
         WHERE message.network = ? AND NOT message.is_group AND message.thread = other.thread`,
        [network, network]
    );
}
