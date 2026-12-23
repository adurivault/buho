import { describe, it, expect } from 'vitest';
import { readDrop, routeEntries, buildArchiveContext } from './registry';
import { metaJsonParser, metaNetwork } from './metaJson/parser';
import { whatsappTextParser, inferDayFirst, parseWhatsappChat } from './whatsappText/parser';
import { normalizedJsonParser } from './normalizedJson/parser';
import { PEEK_LENGTH, type ImportEntry } from './types';

/** An in-memory entry, standing in for a zip member or a picked file. */
function entry(path: string, content: string): ImportEntry {
    return {
        path,
        name: path.split('/').pop() ?? path,
        peek: async (length) => content.slice(0, length),
        text: async () => content,
        bytes: async () => new TextEncoder().encode(content),
    };
}

// --- Fixtures --------------------------------------------------------------

/** Raw Meta thread file, mojibake included — exactly how Meta ships it. */
const META_THREAD = JSON.stringify({
    participants: [{ name: 'ZoÃ© Martel' }, { name: 'Jules' }],
    messages: [
        {
            sender_name: 'ZoÃ© Martel',
            timestamp_ms: 1714550400000,
            content: "C'est notÃ© !",
            reactions: [{ reaction: 'â¤', actor: 'Jules' }],
        },
        {
            sender_name: 'Jules',
            timestamp_ms: 1714550700000,
            photos: [{ uri: 'messages/inbox/noemi_123/photos/1234_n.jpg' }],
        },
        {
            sender_name: 'Jules',
            timestamp_ms: 1714550900000,
            audio_files: [{ uri: 'messages/inbox/noemi_123/audio/voice.opus' }],
        },
    ],
    title: 'ZoÃ© Martel',
    thread_path: 'inbox/noemi_123',
});

const NORMALIZED_THREAD = JSON.stringify({
    participants: ['Jules Du Marin', 'Dana Fox'],
    threadName: 'Dana Fox_0',
    messages: [
        {
            senderName: 'Jules Du Marin',
            text: 'Hello',
            timestamp: 1714550400000,
            type: 'text',
            media: [],
            reactions: [],
            isUnsent: false,
        },
    ],
});

const WHATSAPP_IOS = `‎[06/03/2024, 14:32:01] Messages and calls are end-to-end encrypted.
[06/03/2024, 14:32:05] Alice: Salut !
[06/03/2024, 14:33:00] Jules: Salut, ça va ?
On se voit demain ?
[06/03/2024, 14:35:00] Alice: ‎<attached: 00000042-PHOTO-2024-03-06-14-35-00.jpg>
[13/03/2024, 09:00:00] Alice: Coucou`;

const WHATSAPP_ANDROID = `06/03/2024, 14:32 - Alice: Salut !
06/03/2024, 14:33 - Jules: Hello
07/03/2024, 08:15 - Alice: <Media omitted>`;

const WHATSAPP_US = `3/6/24, 2:32 PM - Alice: Hi there
3/6/24, 2:40 PM - Jules: Hello
12/25/24, 9:00 AM - Alice: Merry Christmas`;

// --- Routing ---------------------------------------------------------------

describe('routeEntries', () => {
    it('sends each file to the parser that owns it', async () => {
        const entries = [
            entry('messages/inbox/noemi_123/message_1.json', META_THREAD),
            entry('Dana Fox_0.json', NORMALIZED_THREAD),
            entry('WhatsApp Chat with Alice.txt', WHATSAPP_IOS),
        ];

        const { matched, unmatched } = await routeEntries(entries);
        const byParser = new Map([...matched].map(([p, e]) => [p.id, e.map((x) => x.name)]));

        expect(byParser.get('meta-json')).toEqual(['message_1.json']);
        expect(byParser.get('normalized-json')).toEqual(['Dana Fox_0.json']);
        expect(byParser.get('whatsapp-text')).toEqual(['WhatsApp Chat with Alice.txt']);
        expect(unmatched).toHaveLength(0);
    });

    it('reports readable files it recognises nothing in, instead of swallowing them', async () => {
        const { matched, unmatched } = await routeEntries([
            entry('notes.txt', 'just some prose, no timestamps at all'),
            entry('settings.json', '{"theme":"dark"}'),
        ]);

        expect(matched.size).toBe(0);
        expect(unmatched.map((e) => e.name)).toEqual(['notes.txt', 'settings.json']);
    });

    it('never opens attachments', async () => {
        const exploding: ImportEntry = {
            path: 'media/photo.jpeg',
            name: 'photo.jpeg',
            peek: async () => {
                throw new Error('binary read');
            },
            text: async () => {
                throw new Error('binary read');
            },
            bytes: async () => {
                throw new Error('binary read');
            },
        };
        const { matched, unmatched } = await routeEntries([exploding]);
        expect(matched.size).toBe(0);
        expect(unmatched).toHaveLength(0);
    });

    /**
     * Routing touches every entry in the drop, so reading them whole here would
     * hold the entire import in memory before a single row is parsed — the point
     * of `peek` existing apart from `text`.
     */
    it('routes on the head alone, never the full contents', async () => {
        let fullReads = 0;
        const entries: ImportEntry[] = [
            'messages/inbox/noemi_123/message_1.json',
            'WhatsApp Chat with Alice.txt',
            'settings.json',
        ].map((path) => {
            const content = path.endsWith('.txt')
                ? WHATSAPP_IOS
                : path.includes('inbox')
                  ? META_THREAD
                  : '{"theme":"dark"}';
            return {
                path,
                name: path.split('/').pop() ?? path,
                peek: async (length: number) => content.slice(0, length),
                text: async () => {
                    fullReads += 1;
                    return content;
                },
                bytes: async () => new TextEncoder().encode(content),
            };
        });

        const { matched, unmatched } = await routeEntries(entries);

        expect(fullReads).toBe(0);
        expect(matched.size).toBe(2);
        expect(unmatched.map((e) => e.name)).toEqual(['settings.json']);
    });

    /**
     * A `.fit` file has no head a `match` could read, and a zip member cannot be
     * inflated by prefix — so peeking one would decompress the whole file to
     * throw the result away, thousands of times over for a Garmin export.
     */
    it('never peeks at a binary entry', async () => {
        let peeks = 0;
        const { matched, unmatched } = await routeEntries([
            {
                path: 'UploadedFiles_0-_Part1.zip/jules.marin_123.fit',
                name: 'jules.marin_123.fit',
                peek: async () => {
                    peeks += 1;
                    return '';
                },
                text: async () => '',
                bytes: async () => new Uint8Array([0x0e, 0x10]),
            },
        ]);

        expect(peeks).toBe(0);
        // Still routed, on its path alone.
        expect([...matched.keys()].map((p) => p.id)).toEqual(['garmin']);
        expect(unmatched).toHaveLength(0);
    });

    /**
     * Both exports carry `.fit`, and only the naming tells them apart: Strava
     * names a file after the activity id and nothing else, where Garmin prefixes
     * every one of its own with the account it belongs to. Routed to the wrong
     * parser, a Strava track would be filed as a Garmin recording and win the
     * minute-by-minute precedence it should be losing.
     */
    it('tells a Strava .fit from a Garmin one by its name', async () => {
        const fit = (path: string): ImportEntry => ({
            path,
            name: path.split('/').pop() ?? path,
            peek: async () => '',
            text: async () => '',
            bytes: async () => new Uint8Array([0x0e, 0x10]),
        });

        const { matched } = await routeEntries([
            fit('export_5533489/activities/3532374681.fit'),
            fit('UploadedFiles_0-_Part1.zip/jules.marin_123.fit'),
        ]);

        const byParser = new Map(
            [...matched].map(([parser, entries]) => [parser.id, entries.map((e) => e.name)])
        );
        expect(byParser.get('strava')).toEqual(['3532374681.fit']);
        expect(byParser.get('garmin')).toEqual(['jules.marin_123.fit']);
    });

    /** The formats a decade of uploads left behind, gzipped as Strava ships them. */
    it('claims every track format a Strava export holds', async () => {
        const { matched, unmatched } = await routeEntries(
            ['11817773229.gpx', '20774542872.fit.gz', '2385994471.tcx.gz'].map((name) => ({
                path: `activities/${name}`,
                name,
                peek: async () => '',
                text: async () => '<gpx />',
                bytes: async () => new Uint8Array([0x1f, 0x8b]),
            }))
        );

        expect([...matched.keys()].map((parser) => parser.id)).toEqual(['strava']);
        expect(unmatched).toHaveLength(0);
    });

    it('asks for no more than the peek length', async () => {
        const asked: number[] = [];
        await routeEntries([
            {
                path: 'messages/inbox/x/message_1.json',
                name: 'message_1.json',
                peek: async (length) => {
                    asked.push(length);
                    return META_THREAD.slice(0, length);
                },
                text: async () => META_THREAD,
                bytes: async () => new TextEncoder().encode(META_THREAD),
            },
        ]);

        expect(asked).toEqual([PEEK_LENGTH]);
    });

    it('reads several services from one drop', async () => {
        const { threads } = await readDrop([
            entry('messages/inbox/noemi_123/message_1.json', META_THREAD),
            entry('WhatsApp Chat with Alice.txt', WHATSAPP_IOS),
        ]);

        expect(new Set(threads.map((t) => t.network))).toEqual(new Set(['unknown', 'whatsapp']));
    });
});

// --- Meta ------------------------------------------------------------------

describe('metaJsonParser', () => {
    const ctx = buildArchiveContext([
        entry('your_facebook_activity/messages/inbox/noemi_123/message_1.json', META_THREAD),
    ]);

    it('repairs the latin1 mojibake Meta ships', async () => {
        const { threads: [thread] = [] } = await metaJsonParser.parse(
            [entry('messages/inbox/noemi_123/message_1.json', META_THREAD)],
            ctx
        );
        expect(thread.threadName).toBe('Zoé Martel');
        expect(thread.messages[0].text).toBe("C'est noté !");
        expect(thread.messages[0].sender).toBe('Zoé Martel');
        expect(thread.messages[0].reactions).toEqual(['❤']);
    });

    it('collapses the attachment buckets into one media kind', async () => {
        const { threads: [thread] = [] } = await metaJsonParser.parse(
            [entry('messages/inbox/noemi_123/message_1.json', META_THREAD)],
            ctx
        );
        expect(thread.messages.map((m) => m.mediaKind)).toEqual(['none', 'photo', 'voice']);
        expect(thread.messages.map((m) => m.kind)).toEqual(['text', 'media', 'media']);
    });

    it('merges message_1/message_2 of the same folder into one thread', async () => {
        const { threads = [] } = await metaJsonParser.parse(
            [
                entry('messages/inbox/noemi_123/message_1.json', META_THREAD),
                entry('messages/inbox/noemi_123/message_2.json', META_THREAD),
            ],
            ctx
        );
        expect(threads).toHaveLength(1);
        expect(threads[0].messages).toHaveLength(6);
    });

    it('claims a group thread whose participant list fills the whole peek', () => {
        // Real regression: a 40-person group spends the first 2 KB listing names,
        // so `sender_name` never appears in the peek and the content check fails.
        // 16 threads were being dropped from a real export because of it.
        const participants = Array.from({ length: 60 }, (_, i) => ({
            name: `Participant With A Fairly Long Name ${i}`,
        }));
        const bigGroup = JSON.stringify({
            participants,
            messages: [{ sender_name: 'Someone', timestamp_ms: 1714550400000, content: 'hi' }],
        });
        const entry = {
            path: 'your_facebook_activity/messages/inbox/bigparty_889510171093778/message_1.json',
            name: 'message_1.json',
            peek: async (length: number) => bigGroup.slice(0, length),
            text: async () => bigGroup,
            bytes: async () => new TextEncoder().encode(bigGroup),
        };
        const peek = bigGroup.slice(0, 2048);

        expect(peek).not.toContain('"sender_name"'); // the trap
        expect(metaJsonParser.match(entry, peek)).toBeGreaterThan(0);
    });

    it('reads every mailbox, not just the inbox', () => {
        // `e2ee_cutover` holds everything said before a conversation was switched
        // to end-to-end encryption — years of history for some threads.
        for (const box of [
            'inbox',
            'e2ee_cutover',
            'archived_threads',
            'filtered_threads',
            'message_requests',
        ]) {
            const entry = {
                path: `your_facebook_activity/messages/${box}/someone_123/message_1.json`,
                name: 'message_1.json',
                peek: async () => '{}',
                text: async () => '{}',
                bytes: async () => new TextEncoder().encode('{}'),
            };
            expect(metaJsonParser.match(entry, '{}')).toBeGreaterThan(0);
        }
    });

    it('tells Instagram from Messenger by the paths around the thread', () => {
        const instagram = buildArchiveContext([
            entry('your_instagram_activity/messages/inbox/x/message_1.json', META_THREAD),
        ]);
        const messenger = buildArchiveContext([
            entry('your_facebook_activity/messages/inbox/x/message_1.json', META_THREAD),
        ]);
        const bare = buildArchiveContext([entry('messages/inbox/x/message_1.json', META_THREAD)]);

        expect(metaNetwork(instagram)).toBe('instagram');
        expect(metaNetwork(messenger)).toBe('messenger');
        // Nothing names the service: saying so beats guessing.
        expect(metaNetwork(bare)).toBe('unknown');
    });
});

// --- Normalized ------------------------------------------------------------

describe('normalizedJsonParser', () => {
    it('claims the camelCase format and not the Meta one', () => {
        const normalized = entry('Dana Fox_0.json', NORMALIZED_THREAD);
        const meta = entry('message_1.json', META_THREAD);

        expect(normalizedJsonParser.match(normalized, NORMALIZED_THREAD)).toBeGreaterThan(0);
        expect(normalizedJsonParser.match(meta, META_THREAD)).toBe(0);
        expect(metaJsonParser.match(normalized, NORMALIZED_THREAD)).toBe(0);
    });

    it('strips the numeric suffix from the thread name', async () => {
        const { threads: [thread] = [] } = await normalizedJsonParser.parse(
            [entry('Dana Fox_0.json', NORMALIZED_THREAD)],
            buildArchiveContext([])
        );
        expect(thread.threadName).toBe('Dana Fox');
        expect(thread.network).toBe('messenger');
    });
});

// --- WhatsApp --------------------------------------------------------------

describe('whatsappTextParser', () => {
    const file = entry('WhatsApp Chat with Alice.txt', WHATSAPP_IOS);

    it('reads the iOS bracket grammar and drops the system notice', () => {
        const thread = parseWhatsappChat(WHATSAPP_IOS, file)!;
        expect(thread.network).toBe('whatsapp');
        expect(thread.threadName).toBe('Alice');
        // 4 real messages; the encryption notice has no sender and is dropped.
        expect(thread.messages).toHaveLength(4);
        expect(thread.participants.sort()).toEqual(['Alice', 'Jules']);
    });

    it('folds a continuation line into the message above it', () => {
        const thread = parseWhatsappChat(WHATSAPP_IOS, file)!;
        expect(thread.messages[1].text).toBe('Salut, ça va ?\nOn se voit demain ?');
    });

    it('reads the Android dash grammar', () => {
        const thread = parseWhatsappChat(WHATSAPP_ANDROID, entry('_chat.txt', WHATSAPP_ANDROID))!;
        expect(thread.messages).toHaveLength(3);
        expect(thread.messages[2].mediaKind).toBe('other');
        expect(thread.messages[2].kind).toBe('media');
    });

    it('reads a 12-hour clock and converts PM correctly', () => {
        const thread = parseWhatsappChat(WHATSAPP_US, entry('_chat.txt', WHATSAPP_US))!;
        const first = new Date(thread.messages[0].timestampMs);
        expect(first.getHours()).toBe(14);
        expect(first.getMinutes()).toBe(32);
    });

    it('infers month-first when a second component exceeds 12', () => {
        const thread = parseWhatsappChat(WHATSAPP_US, entry('_chat.txt', WHATSAPP_US))!;
        // "12/25/24" can only be 25 December, which settles the whole file as M/D.
        const christmas = new Date(thread.messages[2].timestampMs);
        expect(christmas.getMonth()).toBe(11);
        expect(christmas.getDate()).toBe(25);
        // …and therefore "3/6/24" is 6 March, not 3 June.
        const first = new Date(thread.messages[0].timestampMs);
        expect(first.getMonth()).toBe(2);
        expect(first.getDate()).toBe(6);
    });

    it('infers day-first when a first component exceeds 12', () => {
        const thread = parseWhatsappChat(WHATSAPP_IOS, file)!;
        // "13/03/2024" pins the file to D/M.
        const last = new Date(thread.messages[3].timestampMs);
        expect(last.getDate()).toBe(13);
        expect(last.getMonth()).toBe(2);
    });

    it('defaults to day-first when nothing disambiguates', () => {
        expect(inferDayFirst([{ day: 6, month: 3 } as never])).toBe(true);
    });

    it('classifies an attachment by its extension', () => {
        const thread = parseWhatsappChat(WHATSAPP_IOS, file)!;
        expect(thread.messages[2].mediaKind).toBe('photo');
    });

    it('does not claim a prose .txt that merely opens with a date', () => {
        const prose = entry('notes.txt', 'Bought milk today.\nCalled the plumber.');
        expect(whatsappTextParser.match(prose, 'Bought milk today.')).toBe(0);
    });

    const chatOf = (content: string) => parseWhatsappChat(content, entry('_chat.txt', content))!;
    const localTime = (...parts: [number, number, number, number, number, number?]) =>
        new Date(...parts).getTime();

    it.each([
        ['Android', '2024-03-06 14:32 - Alice: hej'],
        ['Android, with a comma', '2024-03-06, 14:32 - Alice: hej'],
        ['Android, with slashes', '2024/03/06 14:32 - Alice: hej'],
        ['Android, in French', '2024-03-06 à 14:32 - Alice : hej'],
        ['a 12-hour clock', '2024-03-06, 2:32 p.m. - Alice: hej'],
        ['iOS', '[2024-03-06 14:32:00] Alice: hej'],
        ['iOS, with a comma', '[2024-03-06, 14:32:00] Alice: hej'],
    ])('reads a year-first date: %s', (_, line) => {
        const [message] = chatOf(line).messages;
        expect(message.sender).toBe('Alice');
        expect(message.text).toBe('hej');
        expect(message.timestampMs).toBe(localTime(2024, 2, 6, 14, 32));
    });

    it('takes the month of a year-first date as written, whatever the other dates say', () => {
        const chat = chatOf(`2024-03-06 14:32 - Alice: hej
2024-03-25 09:00 - Jules: hej hej`);
        expect(chat.messages.map((message) => message.timestampMs)).toEqual([
            localTime(2024, 2, 6, 14, 32),
            localTime(2024, 2, 25, 9, 0),
        ]);
        // Month-first elsewhere in the file does not turn it around.
        const mixed = chatOf(`2024-03-06 14:32 - Alice: hej
12/25/24, 9:00 AM - Jules: hi`);
        expect(mixed.messages[0].timestampMs).toBe(localTime(2024, 2, 6, 14, 32));
        expect(mixed.messages[1].timestampMs).toBe(localTime(2024, 11, 25, 9, 0));
    });

    it('lets a year-first date have no say in the day/month order', () => {
        const yearFirst = { day: 25, month: 3, yearFirst: true };
        const monthFirst = { day: 3, month: 25, yearFirst: false };
        expect(inferDayFirst([yearFirst, monthFirst] as never)).toBe(false);
    });

    it.each([
        '06/03/2024 à 14:32 - Alice : salut',
        '06/03/2024 à 14:32 - Alice: salut',
        '06/03/2024 à 14:32 - Alice\u00A0: salut',
        '06/03/2024\u00A0à\u00A014:32 - Alice\u202F: salut',
    ])('reads an older French export: %j', (line) => {
        const [message] = chatOf(line).messages;
        expect(message.sender).toBe('Alice');
        expect(message.text).toBe('salut');
        expect(message.timestampMs).toBe(localTime(2024, 2, 6, 14, 32));
    });

    it.each([
        '6/3/2024, 2:32 p. m. - Alice: hola',
        '6/3/2024, 2:32 p.m. - Alice: hola',
        '6/3/2024, 2:32 p.\u00A0m. - Alice: hola',
        '6/3/2024, 2:32\u00A0p.\u00A0m. - Alice: hola',
        '6/3/2024, 2:32\u202Fp.\u202Fm. - Alice: hola',
        '6/3/2024, 2:32\u202FPM - Alice: hola',
        '[6/3/24, 2:32:00\u202Fp.\u00A0m.] Alice: hola',
    ])('reads a dotted or spaced AM/PM: %j', (line) => {
        const [message] = chatOf(line).messages;
        expect(message.sender).toBe('Alice');
        expect(message.text).toBe('hola');
        expect(message.timestampMs).toBe(localTime(2024, 2, 6, 14, 32));
    });

    it('puts "12 a. m." at midnight and "12 p. m." at noon', () => {
        const chat = chatOf(`6/3/2024, 12:05 a. m. - Alice: hola
6/3/2024, 12:05 p. m. - Alice: hola`);
        expect(chat.messages.map((message) => new Date(message.timestampMs).getHours())).toEqual([
            0, 12,
        ]);
    });

    it.each([
        ['Swedish', '2024-03-06 14:32 - Alice: hej'],
        ['older French', '06/03/2024 à 14:32 - Alice : salut'],
        ['Spanish', '6/3/2024, 2:32\u00A0p.\u00A0m. - Alice: hola'],
    ])('claims a renamed %s export', (_, line) => {
        expect(whatsappTextParser.match(entry('alice.txt', line), line)).toBeGreaterThan(0);
    });

    it('claims a year-first export that opens on notices alone', () => {
        const notices = '2024-03-06 14:32 - Alice added Jules';
        const named = entry('WhatsApp Chat with Hiking club.txt', notices);
        expect(whatsappTextParser.match(named, notices)).toBeGreaterThan(0);
    });

    it.each([
        ['a log', '2024-03-06 14:32:01 ERROR server: connection lost'],
        ['a log with dashes', '2024-03-06 14:32:01 - INFO: started'],
        ['a log with milliseconds', '2024-03-06 14:32:01,123 - server - INFO - started: ok'],
        ['a log with ISO dates', '2024-03-06T14:32:01Z server: started'],
        ['a log without a level', '[2024-03-06 14:32:01] started'],
        ['a journal', '2024-03-06 14:32 - Called the plumber'],
        ['a dated list', '2024-03-06 - Dentist: 14:30'],
    ])('does not claim %s that starts its lines with the year', (_, line) => {
        const content = `${line}\n${line}`;
        expect(whatsappTextParser.match(entry('notes.txt', content), content)).toBe(0);
    });
});
