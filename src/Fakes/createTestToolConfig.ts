import type { ToolContext } from '../ToolContext.js';

export function createTestToolConfig(context: Partial<ToolContext>): {
  configurable: ToolContext;
} {
  return {
    configurable: {
      chatId: undefined,
      userId: undefined,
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
