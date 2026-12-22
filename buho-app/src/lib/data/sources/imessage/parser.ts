import { isSqlite, openSqlite } from '#lib/data/formats/sqlite.ts';
import type { ParsedThreadDraft } from '#lib/types/messages.ts';
import type { ImportEntry, ParsedRows, SourceParser } from '../types';
import { readChatDb } from './chatDb';

/**
 * Apple's Messages database — `chat.db`, copied out of `~/Library/Messages` on
 * a Mac, or `sms.db` from an unencrypted iPhone backup, where it is stored
 * under the hash of its path. Beside it may come `chat.db-wal`, where SQLite
 * keeps the newest messages until it folds them into the database; it is read
 * over the database when it is there.
 *
 * A binary SQLite file, claimed on its name: a `.db` that turns out to be some
 * other database is passed over when it is opened (see `isChatDb`).
 */

/** `sms.db`'s name in a Finder or iTunes backup: SHA-1 of "HomeDomain-Library/SMS/sms.db". */
export const BACKUP_SMS_DB = '3d0d7e5fb2ce288813306e4d4636395e047a3d28';

const KNOWN_NAME = new RegExp(`^(chat\\.db|sms\\.db|${BACKUP_SMS_DB})(-wal)?$`, 'i');
const ANY_DB = /\.db(-wal)?$/i;
const WAL = /-wal$/i;

export const imessageParser: SourceParser = {
    id: 'imessage',

    match(entry: ImportEntry): number {
        if (KNOWN_NAME.test(entry.name)) return 1;
        // A copy the user renamed — "chat 2.db" — is checked when opened.
        return ANY_DB.test(entry.name) ? 0.5 : 0;
    },

    async parse(entries: ImportEntry[]): Promise<ParsedRows> {
        const threads: ParsedThreadDraft[] = [];
        for (const entry of entries.filter(({ name }) => !WAL.test(name))) {
            const bytes = await entry.bytes();
            // Some other app's `.db`: not worth failing the drop over.
            if (!isSqlite(bytes) && !KNOWN_NAME.test(entry.name)) continue;

            const log = entries.find(({ path }) => path === `${entry.path}-wal`);
            const db = await openSqlite(bytes, await log?.bytes());
            try {
                threads.push(...readChatDb(db));
            } finally {
                db.close();
            }
        }
        return { threads };
    },
};
