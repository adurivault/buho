import type { MessageRow } from '#lib/types/messages.ts';
import { defineTable } from './table';

/**
 * Messages of every service, told apart by `network`.
 *
 * Twins within one drop are kept: inside a single export, "ok" sent twice in a
 * second is two messages the service recorded. Only a second import of the same
 * archive is what the key is for.
 */
export const MESSAGES_TABLE = defineTable<MessageRow>()({
    table: 'messages',
    key: ['network', 'thread', 'timestamp', 'sender', 'text'],
    keepTwins: true,
    columns: {
        network: 'VARCHAR',
        timestamp: 'TIMESTAMP',
        date: 'DATE',
        thread: 'VARCHAR',
        contact: 'VARCHAR',
        is_group: 'BOOLEAN',
        sender: 'VARCHAR',
        direction: 'VARCHAR',
        msg_type: 'VARCHAR',
        media_kind: 'VARCHAR',
        text: 'VARCHAR',
        char_count: 'INTEGER',
        word_count: 'INTEGER',
        emoji_count: 'INTEGER',
        has_question: 'BOOLEAN',
        reaction_count: 'INTEGER',
        reactions: 'VARCHAR',
        is_unsent: 'BOOLEAN',
        gap_seconds: 'DOUBLE',
        reply_delay_seconds: 'DOUBLE',
        is_double_text: 'BOOLEAN',
        session_id: 'INTEGER',
        is_session_start: 'BOOLEAN',
    },
    derived: { msg_index: 'INTEGER' },
    rowId: 'msg_index',
});
