import { describe, expect, it } from 'vitest';
import type { ImportEntry } from '../types';
import { parseWhatsappChat } from './parser';

const CHAT = `[01/03/2024, 14:32:05] Alice: hello
[01/03/2024, 14:33:00] Me: hi`;

const GROUP = `[01/03/2024, 14:30:00] Hiking club: \u200EMessages and calls are end-to-end encrypted.
[01/03/2024, 14:32:05] Alice: hello
[01/03/2024, 14:33:00] Me: hi
[01/03/2024, 14:34:00] Bob: hey`;

function entry(path: string, archive?: string): ImportEntry {
    return {
        path,
        name: path.split('/').at(-1)!,
        archive,
        peek: async () => '',
        text: async () => '',
        bytes: async () => new Uint8Array(),
    };
}

const nameOf = (path: string, archive?: string, chat = CHAT) =>
    parseWhatsappChat(chat, entry(path, archive))?.threadName;

describe('parseWhatsappChat — what a chat is called', () => {
    it.each([
        'WhatsApp Chat with Alice.txt',
        'Discussion WhatsApp avec Alice.txt',
        'WhatsApp Chat mit Alice.txt',
        'Chat de WhatsApp con Alice.txt',
        'Conversa do WhatsApp com Alice.txt',
        'WhatsApp-chat met Alice.txt',
        'WhatsApp Chat with Alice (1).txt',
    ])('reads the name out of "%s"', (file) => {
        expect(nameOf(file)).toBe('Alice');
    });

    /** An iPhone calls every chat `_chat.txt`: without the zip's name they would all be one. */
    it('takes an iPhone chat from the zip it came in', () => {
        expect(nameOf('_chat.txt', 'WhatsApp Chat - Hiking club', GROUP)).toBe('Hiking club');
        expect(nameOf('_chat.txt', 'WhatsApp Chat - Cours - Maths', GROUP)).toBe('Cours - Maths');
        expect(nameOf('_chat.txt', 'Discussion WhatsApp - Alice (2)')).toBe('Alice');
    });

    it('takes it from the folder once unzipped, before the zip around it', () => {
        expect(nameOf('WhatsApp Chat - Hiking club/_chat.txt', undefined, GROUP)).toBe(
            'Hiking club'
        );
        expect(nameOf('WhatsApp Chat - Alice/_chat.txt', 'All my chats')).toBe('Alice');
        // A zip inside a zip leaves its name in the path.
        expect(nameOf('WhatsApp Chat - Alice.zip/_chat.txt', 'WhatsApp Chat - Alice')).toBe(
            'Alice'
        );
    });

    it('keeps the name a renamed export was given', () => {
        expect(nameOf('_chat.txt', 'family 2024', GROUP)).toBe('family 2024');
    });

    it('names a nameless group after who speaks in it', () => {
        const chat = GROUP.split('\n').slice(1).join('\n');
        expect(nameOf('_chat.txt', undefined, chat)).toBe('Alice, Me, Bob');
    });

    /** macOS writes "é" as two characters in a file name, the chat as one. */
    it('recognises an accented name whichever way the system writes it', () => {
        const chat = CHAT.replaceAll('Alice', 'Zoé');
        expect(nameOf('WhatsApp Chat with Zoé.txt'.normalize('NFD'), undefined, chat)).toBe('Zoé');
    });

    it('spells a name as the chat does, not as the file system had to', () => {
        const chat = CHAT.replaceAll('Alice', 'Alice / work');
        expect(nameOf('WhatsApp Chat with Alice _ work.txt', undefined, chat)).toBe('Alice / work');
    });
});

describe('parseWhatsappChat — a group on an iPhone', () => {
    it('leaves out the notices signed with the name of the group', () => {
        const thread = parseWhatsappChat(GROUP, entry('_chat.txt', 'WhatsApp Chat - Hiking club'))!;
        expect(thread.isGroup).toBe(true);
        expect(thread.participants).toEqual(['Alice', 'Me', 'Bob']);
        expect(thread.messages.map((message) => message.sender)).toEqual(['Alice', 'Me', 'Bob']);
    });
});
