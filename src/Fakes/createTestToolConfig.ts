import type { ToolContext } from '../ToolContext.js';

export function createTestToolConfig(context: Partial<ToolContext>): {
  configurable: ToolContext;
} {
  return {
    configurable: {
      runCommand: undefined,
      chatId: undefined,
      userId: undefined,
      telegramMessageId: undefined,
      reminders: undefined,
      telegramService: undefined,
      dallEService: undefined,
      dallEPromptGenerator: undefined,
      identityByChatId: undefined,
      identities: undefined,
      identityResolver: undefined,
      ...context,
    } as ToolContext,
  };
}
