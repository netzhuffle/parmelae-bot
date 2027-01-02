import { expect } from 'bun:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';

import { journey } from './journey.js';
import { itemAt, match } from './match.js';
import { withSession } from './session.js';
import { storedUsage } from './usage.js';

const searchUrl =
  'https://serpapi.com/search?location=Bern%2CCanton+of+Bern%2CSwitzerland&hl=de&gl=ch&api_key=offline&q=Aare+%26+Bern';
const page = 'https://aare.example/event';
const search = { tool: { name: 'search', arguments: { input: 'Aare & Bern' } } };
const browse = { tool: { name: 'web-browser', arguments: { input: page + ',start time' } } };
const vector = {
  url: 'https://api.openai.com/v1/embeddings',
  method: 'POST' as const,
  json: {
    usage: { prompt_tokens: 7, total_tokens: 7 },
    data: [
      { index: 0, embedding: Buffer.from(new Float32Array([1, 0]).buffer).toString('base64') },
    ],
  },
};

journey(
  'search and browsing carry parsed results through the model, history and Telegram',
  async (launch) => {
    const session = await launch();
    await withSession(session, async () => {
      await session.external([
        {
          url: searchUrl,
          json: {
            answer_box: { answer: 'A race' },
            organic_results: [{ title: 'Details', link: page }],
          },
        },
        {
          url: page,
          html: '<body><script>secret</script><p>Noon</p><a href="/course">Map</a></body>',
        },
        vector,
        vector,
      ]);
      await session.plan([
        search,
        browse,
        { chunks: ['It starts at noon.'] },
        { chunks: ['Race at noon'] },
      ]);
      await session.send({ text: '@TestBot When is the race?' });
      const { messages, history, turns, external } = await session.inspect();

      expect(await storedUsage(session)).toMatchObject([
        {
          messageId: 1n,
          fromId: 2n,
          kind: 'DIRECT',
          embeddingTokens: 14n,
          inputTokens: 20n,
          outputTokens: 4n,
          costNanodollars: 101_480n,
        },
      ]);
      const parsed = 'Noon [Map](https://aare.example/course)';
      expect(external).toMatchObject([
        { method: 'GET', url: searchUrl },
        { method: 'GET', url: page },
        {
          method: 'POST',
          url: vector.url,
          body: { model: 'text-embedding-3-small', input: [parsed] },
        },
        {
          method: 'POST',
          url: vector.url,
          body: { model: 'text-embedding-3-small', input: 'start time' },
        },
      ]);
      expect(turns).toHaveLength(4);
      const [searchTurn, browseTurn, summaryTurn, replyTurn] = turns;
      assert(searchTurn && browseTurn && summaryTurn && replyTurn);
      expect(searchTurn.request.tools.map((tool) => tool.name)).toContainValues([
        'search',
        'web-browser',
      ]);
      const result = 'A race\n[Details](https://aare.example/event)';
      expect(browseTurn.request.input.at(-1)).toMatchObject({
        type: 'function_call_output',
        call_id: 'call_1',
        output: result,
      });
      expect(summaryTurn.request).toMatchObject({
        tools: [],
        input: [
          { role: 'user', content: match.stringContaining(parsed + '\n\nI need start time') },
        ],
      });
      expect(replyTurn.request.input.at(-1)).toMatchObject({
        type: 'function_call_output',
        call_id: 'call_2',
        output: 'It starts at noon.',
      });

      const [question, searchAnnouncement, browseAnnouncement, reply] = messages;
      assert(question && searchAnnouncement && browseAnnouncement && reply);
      expect(messages).toMatchObject([
        { text: '@TestBot When is the race?' },
        { text: '[search: {input: Aare & Bern}]' },
        { text: '[web-browser: {input: https://aare.example/event,start time}]' },
        {
          text: 'Race at noon',
          chat: { id: -42 },
          from: { is_bot: true },
          reply_to_message: { message_id: question.message_id },
        },
      ]);
      const storedQuestion = history[0];
      const storedReply = history[3];
      assert(storedQuestion && storedReply);
      expect(history).toMatchObject([
        { telegramMessageId: question.message_id },
        {
          telegramMessageId: searchAnnouncement.message_id,
          toolCalls: [{ id: 'call_1', name: 'search' }],
          toolMessages: [{ toolCallId: 'call_1', text: result }],
          messageAfterToolCallsId: storedReply.id,
        },
        {
          telegramMessageId: browseAnnouncement.message_id,
          toolCalls: [{ id: 'call_2', name: 'web-browser' }],
          toolMessages: [{ toolCallId: 'call_2', text: 'It starts at noon.' }],
          messageAfterToolCallsId: storedReply.id,
        },
        {
          telegramMessageId: reply.message_id,
          text: 'Race at noon',
          replyToMessageId: storedQuestion.id,
        },
      ]);
    });
  },
  30000,
);

journey('search keeps numeric answers and links alongside partial results', async (launch) => {
  const session = await launch();
  await withSession(session, async () => {
    const links = [{ title: 'Details', link: page }];
    await session.external([
      { url: searchUrl, json: { answer_box: { answer: 42 }, organic_results: links } },
      { url: searchUrl, json: { answer_box: [], knowledge_graph: false, organic_results: links } },
    ]);
    await session.plan([search, search, { chunks: ['Found it'] }]);
    await session.send({ text: '@TestBot Search twice' });
    const { turns } = await session.inspect();
    const [, secondSearch, reply] = turns;
    assert(secondSearch && reply);
    expect(secondSearch.request.input.at(-1)).toMatchObject({
      output: `42\n[Details](${page})`,
    });
    expect(reply.request.input.at(-1)).toMatchObject({ output: `[Details](${page})` });
  });
});

journey(
  'empty search and a rejected page reach the next turn without embeddings or summarization',
  async (launch) => {
    const session = await launch();
    await withSession(session, async () => {
      await session.external([
        { url: searchUrl, json: { organic_results: [] } },
        { url: page, status: 503, html: 'Unavailable' },
      ]);
      await session.plan([search, browse, { chunks: ['No start time available'] }]);
      await session.send({ text: '@TestBot Check the race and its website' });
      const { history, messages, turns, external } = await session.inspect();
      expect(external).toHaveLength(2);
      expect(turns).toHaveLength(3);
      const results = ['No good search result found', 'Error: The tool failed.'];
      expect(history.flatMap((row) => row.toolMessages.map((m) => m.text))).toEqual(results);
      expect(turns.slice(1).map((t) => t.request.input.at(-1)?.output)).toEqual(results);
      expect(messages.at(-1)).toMatchObject({
        text: 'No start time available',
        reply_to_message: { message_id: itemAt(messages, 0).message_id },
      });
    });
  },
  30000,
);

journey(
  'an unscripted follow-up page fails verification even when the graph handles the error',
  async (launch) => {
    const session = await launch();
    await withSession(session, async () => {
      await session.external([
        { url: searchUrl, json: { organic_results: [{ title: 'Details', link: page }] } },
      ]);
      await session.plan([search, browse]);
      await expect(session.send({ text: '@TestBot Find the race' })).rejects.toThrow(
        'Unexpected external request GET ' + page,
      );
    });
    const log = await Bun.file(join(session.evidenceDir, 'events.jsonl')).text();
    expect(log).toContain(searchUrl);
    expect(log).toContain('Unexpected external request GET ' + page);
  },
  30000,
);

journey(
  'a page summary sends visible text directly to the model without embeddings',
  async (launch) => {
    const session = await launch();
    await withSession(session, async () => {
      await session.external([
        {
          url: page,
          contentType: 'text/html',
          base64: Buffer.from('<title>Internal</title><body><p>Race day</p></body>').toString(
            'base64',
          ),
        },
      ]);
      await session.plan([
        { tool: { name: 'web-browser', arguments: { input: page } } },
        { chunks: ['Today is race day'] },
        { chunks: ['The race is today'] },
      ]);
      await session.send({ text: '@TestBot Summarize ' + page });
      const { external, turns, history, messages } = await session.inspect();
      expect(external).toHaveLength(1);
      expect(turns).toHaveLength(3);
      const [, summary, reply] = turns;
      assert(summary && reply);
      expect(summary.request.input).toMatchObject([
        { role: 'user', content: match.stringContaining('Text:Race day\n\nI need a summary') },
      ]);
      expect(reply.request.input.at(-1)).toMatchObject({
        type: 'function_call_output',
        output: 'Today is race day',
      });
      expect(history[1]).toMatchObject({ toolMessages: [{ text: 'Today is race day' }] });
      expect(messages.at(-1)).toMatchObject({
        text: 'The race is today',
        reply_to_message: { message_id: itemAt(messages, 0).message_id },
      });
    });
  },
  30000,
);

journey(
  'close reports unused external responses',
  async (launch) => {
    const session = await launch();
    await withSession(session, async () => {
      await session.external([{ url: page, html: 'Unused' }]);
      await expect(session.close()).rejects.toThrow('Unused external response for ' + page);
    });
  },
  30000,
);

journey(
  'a failed search keeps provider diagnostics out of the next turn and history',
  async (launch) => {
    const session = await launch();
    await withSession(session, async () => {
      const error = 'Invalid key demo-****-abcd. See https://diagnostic.example/request';
      await session.external([{ url: searchUrl, json: { error } }]);
      await session.plan([search, { chunks: ['Search unavailable'] }]);
      await session.send({ text: '@TestBot Search for the race' });
      const { turns, history, messages } = await session.inspect();
      const failure = 'Error: The tool failed.';
      expect(itemAt(turns, 1).request.input.at(-1)).toMatchObject({ output: failure });
      expect(itemAt(history, 1).toolMessages).toMatchObject([{ text: failure }]);
      expect(messages.map((message) => message.text)).toEqual([
        '@TestBot Search for the race',
        '[search: {input: Aare & Bern}]',
        'Search unavailable',
      ]);
      expect(await Bun.file(join(session.evidenceDir, 'worker.log')).text()).toContain(error);
    });
  },
);
