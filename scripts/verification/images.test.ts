import { expect } from 'bun:test';
import assert from 'node:assert/strict';

import { journey } from './journey.js';
import { itemAt, match } from './match.js';
import { withSession } from './session.js';
import { storedUsage } from './usage.js';

const request = {
  chatId: -44,
  text: '@TestBot Zeichne zwei rote Velos links neben einem Schild mit «Grüezi».',
};
const prompt = 'Zeichnung von zwei roten Velos links neben einem Schild mit «Grüezi»';
const caption =
  'A drawing of two red bicycles to the left of a sign. The sign reads "Grüezi" in bold, centered black letters. No other text.';
const plan = [{ tool: { name: 'generate-image', arguments: { prompt } } }, { chunks: [caption] }];
const provider = { url: 'https://api.openai.com/v1/images/generations', method: 'POST' as const };
const photo = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64',
);
const generated = {
  ...provider,
  json: {
    data: [{ b64_json: photo.toString('base64') }],
    usage: {
      input_tokens: 18,
      input_tokens_details: { text_tokens: 18, image_tokens: 0 },
      output_tokens: 1100,
      total_tokens: 1118,
    },
  },
};

journey(
  'the image tool preserves quoted lettering in the Flare request, Telegram caption and follow-up',
  async (launch) => {
    const session = await launch();
    await withSession(session, async () => {
      await session.external([generated]);
      await session.plan([...plan, { chunks: ['Here are your bicycles'] }]);
      await session.send(request);
      const { external, history, messages, events, turns } = await session.inspect();
      expect(await storedUsage(session)).toEqual([
        {
          messageId: 1n,
          fromId: 2n,
          kind: 'DIRECT',
          recordedAt: '2026-01-01T08:00:00.000Z',
          inputTokens: 33n,
          cachedInputTokens: 9n,
          cacheWrite30mTokens: 6n,
          cacheWrite12hTokens: 0n,
          outputTokens: 1103n,
          embeddingTokens: 0n,
          costNanodollars: 33_141_880n,
        },
      ]);
      expect(turns).toHaveLength(3);
      const [initial, expansion, replyTurn] = turns;
      assert(initial && expansion && replyTurn);
      expect(initial.request.tools.map((tool) => tool.name)).toContain('generate-image');
      expect(expansion.request.input.at(-1)).toMatchObject({
        role: 'user',
        content: prompt,
      });
      expect(external).toMatchObject([provider]);
      expect(itemAt(external, 0).body).toEqual({
        model: 'gpt-image-2.6-flare',
        prompt: caption,
        n: 1,
        size: '1024x1024',
        quality: 'high',
        output_format: 'png',
      });
      expect(events.filter((event) => event.method === 'sendPhoto')).toMatchObject([
        {
          username: 'TestBot',
          payload: {
            chat_id: '-44',
            photo: { source: photo.toJSON(), filename: 'image.png' },
            caption,
          },
        },
      ]);
      const [question, announcement, image, reply] = messages;
      assert(question && announcement && image && reply);
      expect(messages).toMatchObject([
        { text: request.text },
        { text: `[generate-image: {prompt: ${prompt}}]` },
        {
          chat: { id: -44 },
          from: { is_bot: true },
          photo: [{ file_id: match.any(String) }],
          caption,
        },
        {
          text: 'Here are your bicycles',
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
          toolCalls: [{ name: 'generate-image', id: 'call_1', args: { prompt } }],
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
      await session.plan([{ chunks: ['Grüezi'] }]);
      await session.send({
        chatId: request.chatId,
        replyTo: image.message_id,
        text: 'What does the sign say?',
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
        { role: 'user', content: 'What does the sign say?' },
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
        {
          ...provider,
          status: 400,
          json: { error: { message: 'Invalid image prompt', param: 'prompt' } },
        },
      ]);
      await session.plan([...plan, { chunks: ['Image unavailable'] }]);
      await session.send(request);
      const { external, history, messages, events, turns } = await session.inspect();
      expect(external).toMatchObject([
        { ...provider, body: { prompt: caption }, response: { status: 400 } },
      ]);
      expect(await storedUsage(session)).toMatchObject([
        {
          messageId: 1n,
          fromId: 2n,
          kind: 'DIRECT',
          inputTokens: 15n,
          cachedInputTokens: 9n,
          cacheWrite30mTokens: 6n,
          outputTokens: 3n,
          costNanodollars: 51_880n,
        },
      ]);
      expect(events.filter((event) => event.method === 'sendPhoto')).toHaveLength(0);
      expect(messages).toMatchObject([
        { text: request.text },
        { text: `[generate-image: {prompt: ${prompt}}]` },
        {
          text: 'Image unavailable',
          reply_to_message: { message_id: itemAt(messages, 0).message_id },
        },
      ]);
      const error = 'No image was sent. Tell the requester that image generation failed.';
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

journey('a paid Flare response still counts when Telegram rejects the upload', async (launch) => {
  const session = await launch();
  await withSession(session, async () => {
    await session.reject({ method: 'sendPhoto', code: 400, description: 'Bad photo' });
    await session.external([generated]);
    await session.plan([...plan, { chunks: ['Upload failed'] }]);
    await session.send(request);
    const { history, turns } = await session.inspect();
    expect(history.some((message) => message.imageFileId)).toBeFalse();
    expect(itemAt(turns, 2).request.input.at(-1)).toMatchObject({
      output: match.stringContaining('Bad photo'),
    });
    expect(await storedUsage(session)).toMatchObject([
      {
        messageId: 1n,
        fromId: 2n,
        kind: 'DIRECT',
        inputTokens: 33n,
        outputTokens: 1103n,
        costNanodollars: 33_141_880n,
      },
    ]);
  });
});
