import { expect } from 'bun:test';
import assert from 'node:assert/strict';

import { journey } from './journey.js';
import { itemAt, match } from './match.js';
import { withSession } from './session.js';
import { storedUsage } from './usage.js';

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
      expect(await storedUsage(session)).toEqual([
        {
          messageId: 1n,
          fromId: 2n,
          kind: 'DIRECT',
          recordedAt: '2026-01-01T08:00:00.000Z',
          inputTokens: 15n,
          cachedInputTokens: 9n,
          cacheWrite30mTokens: 6n,
          cacheWrite12hTokens: 0n,
          outputTokens: 3n,
          embeddingTokens: 0n,
          costNanodollars: 80_051_880n,
        },
      ]);
      expect(turns).toHaveLength(3);
      const [initial, expansion, replyTurn] = turns;
      assert(initial && expansion && replyTurn);
      expect(initial.request.tools.map((tool) => tool.name)).toContain('dall-e');
      expect(expansion.request.input.at(-1)).toMatchObject({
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
      const [question, announcement, image, reply] = messages;
      assert(question && announcement && image && reply);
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
          reply_to_message: { message_id: question.message_id },
        },
      ]);
      const result = 'Successfully sent the image to the Telegram chat: ' + caption;
      expect(replyTurn.request.input.at(-1)).toMatchObject({
        type: 'function_call_output',
        call_id: 'call_1',
        output: result,
      });
      const storedQuestion = history[0];
      const storedReply = history[3];
      assert(storedQuestion && storedReply);
      assert(image.photo);
      const fileId = itemAt(image.photo, 0).file_id;
      expect(history).toMatchObject([
        { telegramMessageId: question.message_id },
        {
          telegramMessageId: announcement.message_id,
          toolCalls: [{ name: 'dall-e', id: 'call_1', args: { prompt } }],
          toolMessages: [{ toolCallId: 'call_1', text: result }],
          messageAfterToolCallsId: storedReply.id,
        },
        {
          telegramMessageId: image.message_id,
          chatId: '-44',
          imageFileId: fileId,
          text: caption,
        },
        {
          telegramMessageId: reply.message_id,
          replyToMessageId: storedQuestion.id,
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
      expect(await storedUsage(session)).toMatchObject([
        { messageId: 1n, costNanodollars: 51_880n },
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
