import { ChatGptService } from '../ChatGptService.js';
import { ImageService } from '../ImageService.js';
import { EmulatorIdentity } from '../MessageGenerators/Identities/EmulatorIdentity.js';
import type { Identity } from '../MessageGenerators/Identities/Identity.js';
import { IdentityResolverService } from '../MessageGenerators/Identities/IdentityResolverService.js';
import { SchiParmelaeIdentity } from '../MessageGenerators/Identities/SchiParmelaeIdentity.js';
import { ImagePromptGenerator } from '../MessageGenerators/ImagePromptGenerator.js';
import type { ToolContext } from '../ToolContext.js';
import { TelegramServiceFake } from './TelegramServiceFake.js';

function unexpectedCall(): never {
  throw new Error('Provide this dependency in createTestToolConfig');
}

export function createTestToolConfig(context: Partial<ToolContext>): { configurable: ToolContext } {
  const identities = context.identities ?? {
    schiParmelae: new SchiParmelaeIdentity(),
    emulator: new EmulatorIdentity(),
  };
  return {
    configurable: {
      runCommand: context.runCommand ?? unexpectedCall,
      chatId: context.chatId ?? 1n,
      userId: context.userId ?? 2n,
      telegramMessageId: context.telegramMessageId ?? 3,
      reminders: context.reminders ?? {
        schedule: unexpectedCall,
        claimAnnouncement: unexpectedCall,
        releaseAnnouncement: unexpectedCall,
      },
      telegramService: context.telegramService ?? new TelegramServiceFake(),
      imageService: context.imageService ?? new ImageService(unexpectedCall),
      imagePromptGenerator:
        context.imagePromptGenerator ??
        new ImagePromptGenerator(new ChatGptService({ getModel: unexpectedCall })),
      identityByChatId: context.identityByChatId ?? new Map<bigint, Identity>(),
      identities,
      identityResolver:
        context.identityResolver ??
        new IdentityResolverService(identities.schiParmelae, identities.emulator),
    },
  };
}
