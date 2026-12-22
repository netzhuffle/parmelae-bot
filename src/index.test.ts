import { describe, test, expect, beforeEach } from 'bun:test';

import { Bot } from './Bot.js';
import container from './inversify.config.js';

describe('Application Startup', () => {
  beforeEach(() => {
    Bun.env.USERNAME = 'test-bot';
    Bun.env.TELEGRAM_TOKEN = 'test-token';
    Bun.env.OPENAI_API_KEY = 'test-openai-key';
    Bun.env.HELICONE_API_KEY = 'test-helicone-key';
    Bun.env.SERPAPI_API_KEY = 'test-serpapi-key';
    Bun.env.CHAT_ALLOWLIST = '123456789';
  });

  test('should resolve Bot service from container', () => {
    expect(async () => {
      const bot = await container.getAsync<Bot>(Bot);

      expect(bot).toBeDefined();
      expect(bot).toBeInstanceOf(Bot);
      expect(typeof bot.start).toBe('function');
    }).not.toThrow();
  });
});
