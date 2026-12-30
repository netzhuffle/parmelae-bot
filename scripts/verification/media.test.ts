import { expect } from 'bun:test';
import { join } from 'node:path';

import { journey } from './journey.js';
import { itemAt } from './match.js';
import { snapshotSchema } from './protocol.js';
import { withSession } from './session.js';

journey(
  'the model receives the largest photo, video and sticker previews with their captions',
  async (launch) => {
    const session = await launch();
    await withSession(session, async () => {
      await session.send({
        photo: [
          { fileId: 'lake', width: 800, height: 600 },
          { fileId: 'preview', width: 120, height: 90 },
        ],
        caption: 'Lake in June',
      });
      await session.send({ video: 'film', thumbnail: 'still', caption: 'Travel' });
      await session.send({ videoNote: 'note', thumbnail: 'frame' });
      await session.send({ sticker: 'flower', thumbnail: 'rose' });
      await session.plan([{ chunks: ['In Bern'] }]);
      await session.send({ text: '@TestBot where?' });

      const { events, turns, messages } = await session.inspect();
      const files = events.filter((event) => event.method === 'getFile');
      expect(files.map((event) => event.payload)).toEqual([
        { file_id: 'lake' },
        { file_id: 'still' },
        { file_id: 'frame' },
        { file_id: 'rose' },
      ]);
      expect(turns).toHaveLength(1);
      const url = 'https://api.telegram.org/file/bot1:offline/files/';
      const media = itemAt(turns, 0).request.input.filter((entry) => Array.isArray(entry.content));
      expect(media).toMatchObject([
        {
          role: 'user',
          content: [
            { type: 'input_image', image_url: url + 'lake.jpg' },
            { type: 'input_text', text: 'Lake in June' },
          ],
        },
        {
          role: 'user',
          content: [
            { type: 'input_image', image_url: url + 'still.jpg' },
            { type: 'input_text', text: '[🎬: 5 Sekunden]: Travel' },
          ],
        },
        {
          role: 'user',
          content: [
            { type: 'input_image', image_url: url + 'frame.jpg' },
            { type: 'input_text', text: '[Video-Nachricht: 5 Sekunden]' },
          ],
        },
        { role: 'user', content: [{ type: 'input_image', image_url: url + 'rose.jpg' }] },
      ]);
      expect(messages.at(-1)).toMatchObject({
        text: 'In Bern',
        reply_to_message: { text: '@TestBot where?' },
      });
    });
  },
);

journey(
  'drafts appear at 30 and 75 ms, then the formatted final cancels the queued update',
  async (launch) => {
    const session = await launch();
    await withSession(session, async () => {
      const { now } = await session.ready();
      await session.plan([
        { chunks: ['😀Hi ', '*Bob*', ' and', ' Alice'], delays: [0, 40, 40, 5] },
      ]);
      expect(await session.send({ text: '@TestBot say hello' })).toMatchObject({ type: 'waiting' });
      await session.advance(29);
      expect((await session.inspect()).events.map((event) => event.method)).toEqual([
        'sendChatAction',
      ]);
      await session.advance(1);
      await session.advance(10);
      await session.advance(35);
      const pending = await session.inspect();
      const entities = [{ type: 'bold', offset: 5, length: 3 }];
      const drafts = pending.events.filter((event) => event.method === 'sendMessageDraft');
      expect(drafts).toMatchObject([
        {
          at: now + 30,
          payload: { draft_id: 1, chat_id: '-42', text: '😀Hi ', parse_mode: 'MarkdownV2' },
          response: true,
        },
        {
          at: now + 75,
          payload: { draft_id: 1, chat_id: '-42', text: '😀Hi Bob', entities },
          response: true,
        },
      ]);
      expect(pending.messages).toHaveLength(1);
      expect(pending.history).toHaveLength(1);
      await session.advance(5);
      expect(await session.advance(5)).toEqual({ type: 'settled' });
      await session.advance(1000);
      const { events, messages, history } = await session.inspect();
      expect(events.slice(pending.events.length)).toMatchObject([
        {
          method: 'sendMessage',
          at: now + 85,
          payload: { text: '😀Hi Bob and Alice', entities, reply_parameters: { message_id: 1 } },
        },
      ]);
      expect(messages).toMatchObject([
        { text: '@TestBot say hello' },
        { text: '😀Hi Bob and Alice', entities, reply_to_message: { message_id: 1 } },
      ]);
      expect(history).toMatchObject([
        { text: '@TestBot say hello' },
        {
          text: '😀Hi *Bob* and Alice',
          replyToMessageId: itemAt(history, 0).id,
          telegramMessageId: itemAt(messages, 1).message_id,
        },
      ]);
    });
  },
);

journey('Telegram accepts a trimmed draft and rejects an oversized final reply', async (launch) => {
  const session = await launch();
  const tail = 'x'.repeat(4096);
  await withSession(session, async () => {
    await session.plan([{ chunks: ['a' + tail, 'b'], delays: [0, 40] }]);
    await session.send({ text: '@TestBot long reply' });
    await session.advance(30);
    const { events } = await session.inspect();
    expect(events.at(-1)).toMatchObject({
      method: 'sendMessageDraft',
      payload: { text: tail },
      response: true,
    });
    await expect(session.advance(10)).rejects.toThrow('message is too long');
  });
  const state = snapshotSchema.parse(
    await Bun.file(join(session.evidenceDir, 'state.json')).json(),
  );
  expect(state.events).toMatchObject([
    { method: 'sendChatAction' },
    { method: 'sendMessageDraft', response: true },
    { method: 'sendMessage', payload: { text: 'a' + tail + 'b' }, error: { error_code: 400 } },
  ]);
  expect(state.messages).toMatchObject([{ text: '@TestBot long reply' }]);
  expect(state.history).toMatchObject([{ text: '@TestBot long reply' }]);
});
