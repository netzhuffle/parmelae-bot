import { expect } from 'bun:test';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

import { readInstallation } from './evidence.js';
import { journey } from './journey.js';
import { itemAt } from './match.js';
import { withSession } from './session.js';
import type { Session } from './session.js';

const commands: [string, string][] = [
  [
    '/info@TestBot',
    'Sie können mich nach dem aktuellen Status von Minecraft fragen oder mich bitten, Skycreate zu starten, zu stoppen oder zu backuppen.',
  ],
  [
    '/comment@TestBot',
    'Ich würde Ihnen gerne einen Kommentar dazu abgeben, aber dazu müssen Sie mich in einer Antwort auf einen Text fragen, s’il vous plait.',
  ],
  ['/unknown@TestBot', 'Dieses Kommando ist unbekannt. Ich weiss nicht, was ich tun soll.'],
];

async function evidence(session: Session) {
  const { scratch } = await readInstallation(session.evidenceDir);
  expect(existsSync(scratch)).toBe(false);
  return Bun.file(join(session.evidenceDir, 'events.jsonl')).text();
}

journey(
  'commands reply once to their original message only in the allowed chat',
  async (launch) => {
    const session = await launch();
    await withSession(session, async () => {
      expect(await session.ready()).toEqual({
        type: 'ready',
        id: session.id,
        now: Date.parse('2026-01-01T08:00:00Z'),
      });
      expect(await session.inspect()).toEqual({
        progress: { type: 'settled' },
        messages: [],
        history: [],
        events: [],
        turns: [],
        commands: [],
        external: [],
        reminders: [],
      });

      for (const [index, [text, reply]] of commands.entries()) {
        await session.send({ text });
        await session.send({ text, chatId: -43 });
        const { messages, history, events } = await session.inspect();
        expect(messages).toHaveLength((index + 1) * 3);
        expect(history).toHaveLength(messages.length);
        expect(events.map((event) => event.method)).toEqual(
          Array<string>(index + 1).fill('sendMessage'),
        );
        const source = itemAt(messages, -3);
        const response = itemAt(messages, -2);
        const denied = itemAt(messages, -1);
        expect(source).toMatchObject({ chat: { id: -42 }, from: { id: 2 }, text });
        expect(response).toMatchObject({
          chat: { id: -42 },
          from: { id: 1, is_bot: true },
          text: reply,
          reply_to_message: { message_id: source.message_id },
        });
        expect(denied).toMatchObject({ chat: { id: -43 }, from: { id: 2 }, text });
        const original = itemAt(history, -3);
        expect(original).toMatchObject({
          text,
          telegramMessageId: source.message_id,
          chatId: '-42',
          fromId: '2',
        });
        expect(history.at(-2)).toMatchObject({
          text: reply,
          telegramMessageId: response.message_id,
          chatId: '-42',
          fromId: '1',
          replyToMessageId: original.id,
        });
        expect(history.at(-1)).toMatchObject({
          text,
          telegramMessageId: denied.message_id,
          chatId: '-43',
        });
      }
    });
    expect(await evidence(session)).toContain('"type":"closed"');
  },
  30000,
);

journey(
  'an unexpected model request fails the journey and preserves the cause after cleanup',
  async (launch) => {
    const session = await launch();
    await withSession(session, async () => {
      await expect(session.send({ text: '@TestBot hello' })).rejects.toThrow(
        'Unexpected model request for turn 1',
      );
    });
    expect(await evidence(session)).toContain('Unexpected model request for turn 1');
  },
  30000,
);
