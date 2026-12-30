import { expect } from 'bun:test';
import assert from 'node:assert/strict';

import { journey } from './journey.js';
import { itemAt, match } from './match.js';
import { withSession } from './session.js';

const request = { chatId: -44, text: '@TestBot Zeichne einen Fuchs' };
const prompt = 'Zeichnung eines Fuchses';
const caption = 'Detailed ink drawing of a sleepy red fox';
const plan = [{ tool: { name: 'dall-e', arguments: { prompt } } }, { chunks: [caption] }];
const provider = { url: 'https://api.openai.com/v1/images/generations', method: 'POST' as const };
const photo = 'https://images.example/fox.png';

journey(
  'the image tool expands the prompt and sends the provider URL to the requesting chat',
  async (launch) => {
    const session = await launch();
    await withSession(session, async () => {
      await session.external([{ ...provider, json: { data: [{ url: photo }] } }]);
      await session.plan([...plan, { chunks: ['Here is your fox'] }]);
      await session.send(request);
      const { external, history, messages, events, turns } = await session.inspect();
      expect(turns).toHaveLength(3);
      expect(itemAt(turns, 0).request.tools.map((tool) => tool.name)).toContain('dall-e');
      expect(itemAt(turns, 1).request.input.at(-1)).toMatchObject({
        role: 'user',
        content: prompt,
      });
      expect(external).toMatchObject([
        {
          ...provider,
          body: {
            model: 'dall-e-3',
            prompt: caption,
            n: 1,
            size: '1024x1024',
            response_format: 'url',
            quality: 'hd',
            style: 'vivid',
          },
        },
      ]);
      expect(events.filter((event) => event.method === 'sendPhoto')).toMatchObject([
        {
          username: 'TestBot',
          payload: { chat_id: '-44', photo, caption },
        },
      ]);
      expect(messages).toMatchObject([
        { text: request.text },
        { text: '[dall-e: {prompt: Zeichnung eines Fuchses}]' },
        {
          chat: { id: -44 },
          from: { is_bot: true },
          photo: [{ file_id: match.any(String) }],
          caption,
        },
        {
          text: 'Here is your fox',
          reply_to_message: { message_id: itemAt(messages, 0).message_id },
        },
      ]);
      const result = 'Successfully sent the image to the Telegram chat: ' + caption;
      expect(itemAt(turns, 2).request.input.at(-1)).toMatchObject({
        type: 'function_call_output',
        call_id: 'call_1',
        output: result,
      });
      const image = itemAt(messages, 2);
      assert(image.photo);
      const fileId = itemAt(image.photo, 0).file_id;
      expect(history).toMatchObject([
        { telegramMessageId: itemAt(messages, 0).message_id },
        {
          telegramMessageId: itemAt(messages, 1).message_id,
          toolCalls: [{ name: 'dall-e', id: 'call_1', args: { prompt } }],
          toolMessages: [{ toolCallId: 'call_1', text: result }],
          messageAfterToolCallsId: itemAt(history, 3).id,
        },
        {
          telegramMessageId: image.message_id,
          chatId: '-44',
          imageFileId: fileId,
          text: caption,
        },
        {
          telegramMessageId: itemAt(messages, 3).message_id,
          replyToMessageId: itemAt(history, 0).id,
        },
      ]);
      await session.plan([{ chunks: ['It is sleeping'] }]);
      await session.send({
        chatId: request.chatId,
        replyTo: image.message_id,
        text: 'What is it doing?',
      });
      const followUp = await session.inspect();
      expect(itemAt(followUp.turns, 3).request.input.slice(-2)).toMatchObject([
        {
          role: 'user',
          content: [
            {
              type: 'input_image',
              image_url: match.stringContaining('/files/' + fileId + '.jpg'),
            },
            { type: 'input_text', text: caption },
          ],
        },
        { role: 'user', content: 'What is it doing?' },
      ]);
    });
  },
  30000,
);

journey(
  'a rejected image request sends no photo',
  async (launch) => {
    const session = await launch();
    await withSession(session, async () => {
      await session.external([
        { ...provider, status: 400, json: { error: { message: 'Invalid image prompt' } } },
      ]);
      await session.plan([...plan, { chunks: ['Image unavailable'] }]);
      await session.send(request);
      const { external, history, messages, events, turns } = await session.inspect();
      expect(external).toMatchObject([
        { ...provider, body: { prompt: caption }, response: { status: 400 } },
      ]);
      expect(events.filter((event) => event.method === 'sendPhoto')).toHaveLength(0);
      expect(messages).toMatchObject([
        { text: request.text },
        { text: '[dall-e: {prompt: Zeichnung eines Fuchses}]' },
        {
          text: 'Image unavailable',
          reply_to_message: { message_id: itemAt(messages, 0).message_id },
        },
      ]);
      const error = match.stringContaining('400 Invalid image prompt');
      expect(itemAt(turns, 2).request.input.at(-1)).toMatchObject({
        type: 'function_call_output',
        call_id: 'call_1',
        output: error,
      });
      expect(history).toMatchObject([
        { imageFileId: null },
        { imageFileId: null, toolMessages: [{ toolCallId: 'call_1', text: error }] },
        { imageFileId: null, text: 'Image unavailable' },
      ]);
    });
  },
  30000,
);
