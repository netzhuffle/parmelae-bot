import assert from 'node:assert/strict';

import type { LangGraphRunnableConfig } from '@langchain/langgraph';

import type { ImageService } from './ImageService.js';
import type { EmulatorIdentity } from './MessageGenerators/Identities/EmulatorIdentity.js';
import type { Identity } from './MessageGenerators/Identities/Identity.js';
import type { IdentityResolverService } from './MessageGenerators/Identities/IdentityResolverService.js';
import type { SchiParmelaeIdentity } from './MessageGenerators/Identities/SchiParmelaeIdentity.js';
import type { ImagePromptGenerator } from './MessageGenerators/ImagePromptGenerator.js';
import type { ReminderService } from './Reminders/ReminderService.js';
import type { TelegramService } from './TelegramService.js';
import type { RunCommand } from './Tools/minecraftServerCommand.js';

export interface ToolContext {
  runCommand: RunCommand;
  chatId: bigint;
  userId: bigint;
  telegramMessageId: number;
  reminders: Pick<ReminderService, 'schedule' | 'claimAnnouncement' | 'releaseAnnouncement'>;
  telegramService: TelegramService;
  imageService: ImageService;
  imagePromptGenerator: ImagePromptGenerator;
  identityByChatId: Map<bigint, Identity>;
  identities: {
    schiParmelae: SchiParmelaeIdentity;
    emulator: EmulatorIdentity;
  };
  identityResolver: IdentityResolverService;
}

function assertIsToolContext(value: unknown): asserts value is ToolContext {
  assert(typeof value === 'object');
  assert(value !== null);
  assert('runCommand' in value);
  assert('chatId' in value);
  assert('userId' in value);
  assert('telegramMessageId' in value);
  assert('reminders' in value);
  assert('telegramService' in value);
  assert('imageService' in value);
  assert('imagePromptGenerator' in value);
  assert('identityByChatId' in value);
  assert('identities' in value);
  assert('identityResolver' in value);
}

export function getToolContext(config: LangGraphRunnableConfig): ToolContext {
  assertIsToolContext(config.configurable);
  return config.configurable;
}
