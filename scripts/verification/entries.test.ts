import { expect } from 'bun:test';

import { journey } from './journey.js';
import { itemAt, match } from './match.js';
import { withSession } from './session.js';
import type { Input } from './telegram-input.js';

const clock = { tool: { name: 'date-time', arguments: {} } };

journey(
  'a bare mention asks for a target, but a photo with that caption goes to the model',
  async (launch) => {
    const session = await launch();
    await withSession(session, async () => {
      await session.send({ text: '@TestBot' });
      await session.plan([{ chunks: ['A lake'] }]);
      await session.send({
        photo: [{ fileId: 'lake', width: 500, height: 300 }],
        caption: '@TestBot',
      });
      const { messages, turns } = await session.inspect();
      expect(messages.filter((m) => m.from.is_bot)).toMatchObject([
        {
          text: match.stringContaining('in einer Antwort auf einen Text'),
          reply_to_message: { message_id: 1 },
        },
        { text: 'A lake', reply_to_message: { message_id: 3 } },
      ]);
      expect(turns).toHaveLength(1);
      expect(itemAt(turns, 0).request.input.at(-1)).toMatchObject({
        role: 'user',
        content: [
          {
            type: 'input_image',
            image_url: 'https://api.telegram.org/file/bot1:offline/files/lake.jpg',
          },
          { type: 'input_text', text: '@TestBot' },
        ],
      });
    });
  },
);

for (const { text, endpoint, random } of [
  { text: '/comment@TestBot', endpoint: 'What time is it?' },
  { text: '@TestBot', endpoint: 'What time is it?' },
  { text: '@TestBot time?', endpoint: '@TestBot time?' },
  { text: 'Time again?', endpoint: 'Time again?', random: true },
]) {
  journey(`${text} delivers a separate tool announcement and a formatted reply`, async (launch) => {
    const session = await launch();
    await withSession(session, async () => {
      await session.send({ text: 'What time is it?' });
      await session.plan([clock, { chunks: ['*Nine*', ' o’clock'], delays: [0, 50] }]);
      if (random) await session.random(0);
      await session.send({ text, replyTo: 1 });
      await session.advance(30);
      const pending = await session.inspect();
      expect(pending.events).toMatchObject([
        { method: 'sendChatAction', payload: { action: 'typing' } },
        { method: 'sendMessage', payload: { text: '[date-time]' } },
        {
          method: 'sendMessageDraft',
          payload: { text: 'Nine', entities: [{ type: 'bold', offset: 0, length: 4 }] },
        },
      ]);
      await session.advance(20);
      const { messages, turns, history } = await session.inspect();
      expect(messages.slice(2)).toMatchObject([
        { text: '[date-time]' },
        {
          text: 'Nine o’clock',
          entities: [{ type: 'bold', offset: 0, length: 4 }],
          reply_to_message: { message_id: 2 },
        },
      ]);
      expect(itemAt(messages, 2).reply_to_message).toBeUndefined();
      expect(turns).toHaveLength(2);
      expect(itemAt(turns, 0).request.input.at(-1)).toMatchObject({
        role: 'user',
        content: endpoint,
      });
      const output = 'It is 1/1/2026, 9:00:00 AM local time in Switzerland.';
      expect(itemAt(turns, 1).request.input.at(-1)).toMatchObject({
        type: 'function_call_output',
        output,
      });
      expect(history.slice(2)).toMatchObject([
        {
          telegramMessageId: 3,
          messageAfterToolCallsId: itemAt(history, 3).id,
          toolCalls: [{ name: 'date-time', id: 'call_1' }],
          toolMessages: [{ toolCallId: 'call_1', text: output }],
        },
        { telegramMessageId: 4, text: '*Nine* o’clock', replyToMessageId: itemAt(history, 1).id },
      ]);
    });
  });
}

journey(
  'an allowed private command answers while a denied reply to the bot stays silent',
  async (launch) => {
    const session = await launch();
    await withSession(session, async () => {
      await session.seed({ chatId: -43, text: 'Earlier reply' }, 'TestBot');
      await session.send({ chatId: -43, text: 'Another question', replyTo: 1 });
      await session.send({ chatId: 2, text: '/info@TestBot' });
      const { events, messages, turns } = await session.inspect();
      expect(turns).toEqual([]);
      expect(events.map((e) => e.method)).toEqual(['sendMessage']);
      expect(messages.at(-1)).toMatchObject({
        chat: { id: 2 },
        text: match.stringContaining('Minecraft'),
        reply_to_message: { message_id: 1 },
      });
    });
  },
);

journey(
  'the model receives incoming formatting and omits plain text at 2000 characters',
  async (launch) => {
    const session = await launch();
    await withSession(session, async () => {
      const short = 'x'.repeat(1999);
      await session.send({ text: 'Bold here', entities: [{ type: 'bold', offset: 0, length: 4 }] });
      await session.send({ text: short });
      await session.send({ text: 'y'.repeat(2000) });
      await session.plan([{ chunks: ['OK'] }]);
      await session.send({ text: '@TestBot what did you read?' });
      const { turns, history } = await session.inspect();
      expect(itemAt(history, 2).text).toHaveLength(2000);
      expect(
        itemAt(turns, 0)
          .request.input.slice(1)
          .map((entry) => entry.content),
      ).toEqual(['*Bold* here', short, '@TestBot what did you read?']);
    });
  },
);

const location = { latitude: 47, longitude: 8 };
const payment = { total_amount: 500, currency: 'CHF' };
const media: [Input, string][] = [
  [
    {
      attachment: { animation: { duration: 4 }, document: { file_name: 'fallback.gif' } },
      caption: 'Loop',
    },
    '[GIF: 4 Sekunden]: Loop',
  ],
  [{ attachment: { audio: { duration: 8 } } }, '[♫: 8 Sekunden]'],
  [{ attachment: { contact: { first_name: 'Ada' } } }, '[🙍 Kontakt: Ada]'],
  [{ attachment: { dice: { emoji: '🎰', value: 64 } } }, '[Spiel 🎰: gewonnen! (777)]'],
  [{ attachment: { document: { file_name: 'book.pdf' } } }, '[📄: book.pdf]'],
  [{ attachment: { game: { title: 'Chess' } } }, '[Spiel: Chess]'],
  [{ attachment: { location } }, '[📍 (lat: 47, lng: 8)]'],
  [
    {
      attachment: {
        poll: { type: 'quiz', question: 'Where?', options: [{ text: 'Bern' }, { text: 'Zug' }] },
      },
    },
    'Quizfrage: Where?\n[ ] Bern\n[ ] Zug',
  ],
  [{ attachment: { story: { id: 42 } } }, '[Story]'],
  [{ attachment: { voice: { duration: 1 } }, caption: 'Hi' }, '[🎤: 1 Sekunden]: Hi'],
  [
    { attachment: { venue: { title: 'Station', address: 'Main', location }, location } },
    '[🏟️ POI: Station (Main, lat: 47, lng: 8)]',
  ],
  [{ video: 'no-preview' }, '[🎬: 5 Sekunden]'],
  [{ videoNote: 'no-preview' }, '[Video-Nachricht: 5 Sekunden]'],
  [{ attachment: { live_photo: { duration: 2 } } }, '[Live-Foto (2s)]'],
];
const updates: [Input, string][] = [
  [
    { attachment: { checklist: { title: 'Lunch', tasks: [{ text: 'Book' }] } } },
    '[☑️ Checkliste: Lunch]\n[ ] Book',
  ],
  [{ attachment: { giveaway: { winner_count: 2 } } }, '[Giveaway, 2 Gewinner]'],
  [
    { attachment: { giveaway_completed: { winner_count: 2 } } },
    '[Giveaway abgeschlossen: 2 Gewinner]',
  ],
  [{ attachment: { giveaway_winners: { winner_count: 2 } } }, '[Giveaway-Gewinner: 2]'],
  [{ attachment: { gift: { owned_gift_id: 'box' } } }, '[Geschenk: box]'],
  [
    { attachment: { gift_upgrade_sent: { owned_gift_id: 'box' } } },
    '[Geschenk-Upgrade gesendet: box]',
  ],
  [{ attachment: { invoice: { title: 'Tea', ...payment } } }, '[Rechnung: Tea, 500 CHF]'],
  [{ attachment: { paid_media: { star_count: 3 } } }, '[Bezahlmedien: 3 Sterne]'],
  [{ attachment: { passport_data: {} } }, '[Telegram-Passport-Daten]'],
  [{ attachment: { refunded_payment: payment } }, '[Zahlung zurückerstattet: 500 CHF]'],
  [{ attachment: { successful_payment: payment } }, '[Zahlung erfolgreich: 500 CHF]'],
  [{ attachment: { unique_gift: { gift: { title: 'Star' } } } }, '[Einzigartiges Geschenk: Star]'],
  [
    { attachment: { web_app_data: { button_text: 'Open', data: 'Map' } } },
    '[Web-App-Daten über "Open": Map]',
  ],
];

journey(
  'attachments enter storage and the model as text while unsupported updates stay out',
  async (launch) => {
    const session = await launch();
    await withSession(session, async () => {
      await session.send({ attachment: { forum_topic_created: { name: 'Ignored' } } });
      for (const [chatId, examples] of [
        [-42, media],
        [2, updates],
      ] as const) {
        for (const [input] of examples) await session.send({ ...input, chatId });
        await session.plan([{ chunks: ['Read'] }]);
        const text = '@TestBot summarize';
        await session.send({ chatId, text });
        const { history, turns, messages } = await session.inspect();
        const expected = [...examples.map(([, summary]) => summary), text];
        expect(
          history.filter((row) => row.chatId === String(chatId)).map((row) => row.text),
        ).toEqual([...expected, 'Read']);
        expect(
          turns
            .at(-1)
            ?.request.input.slice(1)
            .map((entry) => entry.content),
        ).toEqual(expected);
        expect(messages.at(-1)).toMatchObject({ text: 'Read', reply_to_message: { text } });
      }
    });
  },
);

journey('a bare mention of a bot with underscores still asks for a target', async (launch) => {
  const session = await launch({ username: 'offline_fixture_bot' });
  await withSession(session, async () => {
    await session.send({ text: '@offline_fixture_bot' });
    const { messages, turns } = await session.inspect();
    expect(messages.slice(1)).toMatchObject([
      {
        text: match.stringContaining('in einer Antwort auf einen Text'),
        reply_to_message: { message_id: 1 },
      },
    ]);
    expect(turns).toEqual([]);
  });
});
