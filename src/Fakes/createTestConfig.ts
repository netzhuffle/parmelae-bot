import { Config } from '../Config.js';

export function createTestConfig(): Config {
  const values = {
    USERNAME: 'TestBot',
    TELEGRAM_TOKEN: '1:offline',
    OPENAI_API_KEY: 'test-openai-key',
    HELICONE_API_KEY: 'test-helicone-key',
    SERPAPI_API_KEY: 'test-serpapi-key',
    CHAT_ALLOWLIST: '-1',
  };
  const original = new Map(Object.keys(values).map((key) => [key, Bun.env[key]]));
  Object.assign(Bun.env, values);
  try {
    return new Config();
  } finally {
    for (const [key, value] of original) {
      if (value === undefined) delete Bun.env[key];
      else Bun.env[key] = value;
    }
  }
}
