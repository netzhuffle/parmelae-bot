import { expect } from 'bun:test';
import assert from 'node:assert/strict';

import { journey } from './journey.js';
import { itemAt, match } from './match.js';
import { withSession } from './session.js';
import type { Session } from './session.js';

interface Call {
  name: string;
  args: Record<string, string>;
  result: string;
}
type Snapshot = Awaited<ReturnType<Session['inspect']>>;

function expectCalls({ turns, history }: Snapshot, calls: Call[]) {
  const stored = history.filter((row) => row.toolMessages.length);
  const answer = itemAt(history, -1);
  const requests = turns.slice(-calls.length - 1);
  const rows = stored.slice(-calls.length);
  for (const [index, { name, args, result }] of calls.entries()) {
    const id = 'call_' + itemAt(requests, index).id;
    const row = itemAt(rows, index);
    expect(itemAt(requests, index + 1).request.input.slice(-2)).toMatchObject([
      { type: 'function_call', name, arguments: JSON.stringify(args), call_id: id },
      { type: 'function_call_output', call_id: id, output: result },
    ]);
    expect(row).toMatchObject({
      toolCalls: [{ id, name, args }],
      toolMessages: [{ messageId: row.id, toolCallId: id, text: result }],
      messageAfterToolCallsId: answer.id,
    });
  }
}

const commonTools = [
  'date-time',
  'dice',
  'gpt-model-query',
  'gpt-model-set',
  'identity-query',
  'identity-set',
  'intermediate-answer',
  'schedule-message',
  'search',
  'web-browser',
];

journey(
  'identity and model changes affect later requests and survive rejected changes',
  async (launch) => {
    const session = await launch();
    await withSession(session, async () => {
      const changes: Call[] = [
        { name: 'identity-query', args: {}, result: 'Schi Parmelä' },
        { name: 'gpt-model-query', args: { input: '' }, result: 'gpt-6.2-sol' },
        {
          name: 'gpt-model-set',
          args: { input: 'gpt-6.1-terra' },
          result: 'Success: gpt-6.1-terra will be used from now on.',
        },
        {
          name: 'identity-set',
          args: { identity: 'Emulator' },
          result: 'Success: Emulator will be used from now on.',
        },
      ];
      const rejected: Call[] = [
        {
          name: 'identity-set',
          args: { identity: 'Ghost' },
          result:
            'Error: Unknown identity "Ghost". Available identities: "Schi Parmelä", "Emulator".',
        },
        {
          name: 'gpt-model-set',
          args: { input: 'unknown' },
          result:
            'Error: Unknown model name. Available models: gpt-6-luna, gpt-6.1-terra, gpt-6.2-sol, gpt-6.3-astra.',
        },
      ];
      const queries: Call[] = [
        { name: 'identity-query', args: {}, result: 'Emulator' },
        { name: 'gpt-model-query', args: { input: '' }, result: 'gpt-6.1-terra' },
      ];
      const ask = async (text: string, calls: Call[], answer: string) => {
        await session.plan([
          ...calls.map(({ name, args }) => ({ tool: { name, arguments: args } })),
          { chunks: [answer] },
        ]);
        await session.send({ text });
        const state = await session.inspect();
        expectCalls(state, calls);
        const question = itemAt(state.messages, -calls.length - 2);
        expect(question.text).toBe(text);
        expect(state.messages.at(-1)?.reply_to_message?.message_id).toBe(question.message_id);
        return itemAt(state.turns, -calls.length - 1).request;
      };
      const initial = await ask('@TestBot switch to Emulator and Terra', changes, 'Switched');
      expect(initial.model).toBe('gpt-6.2-sol');
      expect(initial.reasoning).toEqual({ effort: 'low' });
      expect(initial.input[0]).toMatchObject({
        role: 'system',
        content: match.stringContaining('Bundesrat Schi Parmelä'),
      });
      expect(initial.tools.map((t) => t.name).toSorted()).toEqual(
        [
          ...commonTools,
          'generate-image',
          'minecraft-start',
          'minecraft-status',
          'minecraft-stop',
        ].toSorted(),
      );

      const changed = await ask('@TestBot switch to Ghost and unknown', rejected, 'Rejected');
      const unchanged = await ask(
        '@TestBot which identity and model?',
        queries,
        'Emulator and Terra',
      );
      for (const request of [changed, unchanged]) {
        expect(request.model).toBe('gpt-6.1-terra');
        expect(request.reasoning).toEqual({ effort: 'low' });
        expect(request.input[0]).toMatchObject({
          role: 'system',
          content: match.stringContaining('Spiele-Emulator'),
        });
        expect(request.tools.map((t) => t.name).toSorted()).toEqual(commonTools);
      }
      expect(
        unchanged.input
          .filter((item) => item.type === 'function_call_output')
          .map((item) => item.output),
      ).toEqual([...changes, ...rejected].map((call) => call.result));
      expect((await session.inspect()).messages.map((m) => m.text)).toEqual([
        '@TestBot switch to Emulator and Terra',
        '[identity-query]',
        '[gpt-model-query]',
        '[gpt-model-set: {input: gpt-6.1-terra}]',
        '[identity-set: {identity: Emulator}]',
        'Switched',
        '@TestBot switch to Ghost and unknown',
        '[identity-set: {identity: Ghost}]',
        '[gpt-model-set: {input: unknown}]',
        'Rejected',
        '@TestBot which identity and model?',
        '[identity-query]',
        '[gpt-model-query]',
        'Emulator and Terra',
      ]);
    });
  },
  30000,
);

journey(
  'intermediate answer precedes Swiss time and Telegram dice, only the final answer replies',
  async (launch) => {
    const session = await launch();
    await withSession(session, async () => {
      await session.advance(65000);
      const calls: Call[] = [
        {
          name: 'date-time',
          args: {},
          result: 'It is 1/1/2026, 9:01:05 AM local time in Switzerland.',
        },
        { name: 'dice', args: { type: '🎲' }, result: 'Your six sided die rolled a 4.' },
      ];
      await session.plan([
        { tool: { name: 'intermediate-answer', arguments: { input: 'Rolling' } } },
        ...calls.map(({ name, args }) => ({ tool: { name, arguments: args } })),
        { chunks: ['Nine oh one, ', 'rolled four'] },
      ]);
      await session.send({ text: '@TestBot time and roll' });
      const state = await session.inspect();
      const { turns, history, messages } = state;
      expect(turns).toHaveLength(4);
      const [, timeTurn] = turns;
      assert(timeTurn);
      expect(timeTurn.request.input.slice(-2)).toMatchObject([
        {
          type: 'function_call',
          call_id: 'call_1',
          name: 'intermediate-answer',
          arguments: '{"input":"Rolling"}',
        },
        {
          type: 'function_call_output',
          call_id: 'call_1',
          output: 'Successfully sent the text to the telegram chat',
        },
      ]);
      expectCalls(state, calls);
      expect(messages.map((m) => m.text ?? m.dice)).toEqual([
        '@TestBot time and roll',
        'Rolling',
        '[date-time]',
        '[dice: {type: 🎲}]',
        { emoji: '🎲', value: 4 },
        'Nine oh one, rolled four',
      ]);
      const intermediate = itemAt(messages, 1);
      expect(intermediate.reply_to_message).toBeUndefined();
      const question = itemAt(messages, 0);
      const reply = itemAt(messages, 5);
      expect(reply).toMatchObject({ reply_to_message: { message_id: question.message_id } });
      expect(history[1]).toMatchObject({
        telegramMessageId: intermediate.message_id,
        text: 'Rolling',
        replyToMessageId: null,
        toolCalls: null,
      });
      expect(history.at(-1)).toMatchObject({
        telegramMessageId: reply.message_id,
        replyToMessageId: itemAt(history, 0).id,
        text: 'Nine oh one, rolled four',
      });
    });
  },
  30000,
);

journey(
  'Telegram dice games interpret the same roll according to the selected emoji',
  async (launch) => {
    const session = await launch();
    await withSession(session, async () => {
      const games: [string, string][] = [
        ['🎯', 'Game 🎯: You scored 3 out of max. 5 points.'],
        ['🎰', 'Game 🎰: you lost (reels did not stop at 777)'],
        ['🎳', 'Game 🎳: You knocked down 4 of the 6 pins.'],
        ['🏀', 'Game 🏀: Barely in!'],
        ['⚽', 'Game ⚽: Tricky goal (hit both sideposts and went in)!'],
      ];
      const calls = games.map(([type, result]) => ({ name: 'dice', args: { type }, result }));
      await session.plan([
        ...calls.map(({ name, args }) => ({ tool: { name, arguments: args } })),
        { chunks: ['Game over'] },
      ]);
      await session.send({ text: '@TestBot play five games' });
      const state = await session.inspect();
      expectCalls(state, calls);
      expect(state.messages.map((m) => m.text ?? m.dice)).toEqual([
        '@TestBot play five games',
        ...games.flatMap(([emoji]) => ['[dice: {type: ' + emoji + '}]', { emoji, value: 4 }]),
        'Game over',
      ]);
    });
  },
  30000,
);
