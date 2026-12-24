import { expect, jest, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { Update } from '@telegraf/types';

import { applyPendingMigrations } from './Deploy/DatabaseMigrator.js';

function command(id: number): Update.MessageUpdate {
  return {
    update_id: id,
    message: {
      message_id: id,
      date: Date.now() / 1000,
      chat: { id: -42, type: 'group', title: 'Team' },
      from: { id: 2, first_name: 'Alice', is_bot: false },
      text: '/info@TestBot',
    },
  };
}

test('injected updates settle independently through Telegram delivery', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'parmelae-startup-'));
  const environment = {
    USERNAME: 'TestBot',
    TELEGRAM_TOKEN: '1:offline',
    OPENAI_API_KEY: 'test-openai-key',
    HELICONE_API_KEY: 'test-helicone-key',
    SERPAPI_API_KEY: 'test-serpapi-key',
    CHAT_ALLOWLIST: '-42',
    DATABASE_URL: 'file:' + join(directory, 'chat.db'),
  };
  const original = new Map(Object.keys(environment).map((key) => [key, Bun.env[key]]));
  Object.assign(Bun.env, environment);
  jest.useFakeTimers();
  jest.setSystemTime(new Date(2026, 0, 1, 8));
  try {
    await applyPendingMigrations();
    const { createApplication } = await import('./Application.js');
    const firstSend = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    const rejection = new Error('Telegram rejected the second reply');
    const replies: number[] = [];
    const app = await createApplication({
      configureBot(bot, username) {
        const me = {
          id: 1,
          username,
          first_name: username,
          is_bot: true,
          can_join_groups: true,
          can_read_all_group_messages: true,
          supports_inline_queries: false,
        } as const;
        bot.botInfo = me;
        bot.telegram.callApi = (async (method, payload) => {
          if (
            method !== 'sendMessage' ||
            !('reply_parameters' in payload) ||
            !payload.reply_parameters
          ) {
            throw new Error('Unexpected Telegram request: ' + method);
          }
          const target = payload.reply_parameters.message_id;
          replies.push(target);
          if (target === 2) throw rejection;
          firstSend.resolve();
          await release.promise;
          return { ...command(1).message, message_id: 3, from: me, text: 'Reply' };
        }) as typeof bot.telegram.callApi;
      },
    });
    try {
      await app.start({ ingress: 'updates' });
      let settled = false;
      const first = app.handleUpdate(command(1)).finally(() => {
        settled = true;
      });
      await firstSend.promise;
      await expect(app.handleUpdate(command(2))).rejects.toBe(rejection);
      expect(settled).toBe(false);
      expect(replies).toEqual([1, 2]);
      expect(await app.prisma.message.count()).toBe(2);
      release.resolve();
      await first;
      expect(await app.prisma.message.count()).toBe(3);
    } finally {
      release.resolve();
      await app.close();
    }
    await expect(app.handleUpdate(command(4))).rejects.toThrow();
  } finally {
    jest.useRealTimers();
    for (const [key, value] of original) {
      if (value === undefined) delete Bun.env[key];
      else Bun.env[key] = value;
    }
    await rm(directory, { recursive: true });
  }
});
