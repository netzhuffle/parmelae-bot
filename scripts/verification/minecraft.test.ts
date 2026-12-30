import { expect } from 'bun:test';
import { join } from 'node:path';

import { journey } from './journey.js';
import { match } from './match.js';
import { withSession } from './session.js';

journey(
  'Schi Parmelä runs Minecraft tools and relays server output and errors',
  async (launch) => {
    const session = await launch();
    await withSession(session, async () => {
      const cases = [
        [{ action: 'status', stdout: 'offline\n' }, 'offline', 'The server is offline'],
        [{ action: 'start', stdout: 'started\n' }, 'started', 'The server started'],
        [{ action: 'stop', stderr: 'busy\n' }, 'Error: busy', 'The server could not stop'],
        [{ action: 'stop', stdout: 'stopped\n' }, 'stopped', 'The server stopped'],
      ] as const;
      for (const [step, result, reply] of cases) {
        const name = 'minecraft-' + step.action;
        await session.minecraft(step);
        await session.plan([{ tool: { name, arguments: {} } }, { chunks: [reply] }]);
        const text = '@TestBot ' + step.action;
        await session.send({ text });
        const { turns, messages, history, commands } = await session.inspect();
        expect(turns.at(-2)?.request.tools.map((tool) => tool.name)).toContain(name);
        expect(commands.at(-1)?.argv).toEqual([
          'sudo',
          '/usr/local/bin/mscs',
          step.action,
          'offline-world',
        ]);
        expect(history.at(-2)?.toolMessages).toMatchObject([{ text: result }]);
        expect(turns.at(-1)?.request.input.at(-1)).toMatchObject({
          type: 'function_call_output',
          output: result,
        });
        expect(messages.slice(-3)).toMatchObject([
          { text },
          { text: '[' + name + ']' },
          {
            text: reply,
            from: { is_bot: true },
            reply_to_message: { message_id: messages.at(-3)?.message_id },
          },
        ]);
      }

      await session.plan([
        { tool: { name: 'identity-set', arguments: { identity: 'Emulator' } } },
        { chunks: ['Switched'] },
        { chunks: ['No server controls'] },
      ]);
      await session.send({ text: '@TestBot switch to Emulator' });
      await session.send({ text: '@TestBot status' });
      const { turns, commands } = await session.inspect();
      expect(turns.at(-1)?.request.input[0]).toMatchObject({
        role: 'system',
        content: match.stringContaining('Spiele-Emulator'),
      });
      expect(
        turns.at(-1)?.request.tools.filter(({ name }) => name.startsWith('minecraft-')),
      ).toEqual([]);
      expect(commands).toHaveLength(cases.length);
    });
  },
  30000,
);

journey(
  'an unexpected command fails verification even when the tool catches it',
  async (launch) => {
    const session = await launch();
    await withSession(session, async () => {
      await session.minecraft({ action: 'status', stdout: 'online' });
      await session.plan([{ tool: { name: 'minecraft-stop', arguments: {} } }]);
      await expect(session.send({ text: '@TestBot stop' })).rejects.toThrow('Unexpected command');
      const events = await Bun.file(join(session.evidenceDir, 'events.jsonl')).text();
      expect(
        events
          .trim()
          .split('\n')
          .map((line): unknown => JSON.parse(line)),
      ).toContainEqual({
        step: match.any(Number),
        type: 'command',
        command: {
          at: match.any(Number),
          argv: ['sudo', '/usr/local/bin/mscs', 'stop', 'offline-world'],
        },
      });
    });
  },
  30000,
);

journey(
  'closing a session rejects unused Minecraft responses',
  async (launch) => {
    const session = await launch();
    await session.minecraft({ action: 'start', stdout: 'started' });
    await expect(session.close()).rejects.toThrow('Unused Minecraft command start');
  },
  30000,
);
