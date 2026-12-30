import { injectable } from 'inversify';

import { normalizeUsername } from './BotIdentityContext.js';
import { Config } from './Config.js';
import type { SpendKind } from './generated/prisma/enums.js';
import { type GeneratedReplyRequest, ReplyGenerator } from './MessageGenerators/ReplyGenerator.js';
import { MessageUsage } from './MessageUsage.js';
import { MessageRepository } from './Repositories/MessageRepository.js';
import { TelegramService } from './TelegramService.js';

@injectable()
export class GeneratedReplyDelivery {
  constructor(
    private readonly config: Config,
    private readonly usage: MessageUsage,
    private readonly telegram: TelegramService,
    private readonly replyGenerator: ReplyGenerator,
    private readonly messageRepository: MessageRepository,
  ) {}

  async deliver(request: GeneratedReplyRequest, kind: SpendKind): Promise<void> {
    if (
      normalizeUsername(request.trigger.from.username ?? '') ===
      normalizeUsername(this.config.primaryBot.username)
    ) {
      return;
    }
    const { chatId, telegramMessageId } = request.trigger;
    void this.telegram.sendTyping(chatId);
    const session = this.telegram.createModelTextSession(chatId, telegramMessageId);
    const response = await this.usage.track(request.trigger.id, kind, () =>
      this.replyGenerator.generate(request, (text) => this.telegram.send(text, chatId), session),
    );
    const replyId = await session.sendFinalText(response.text);
    await this.messageRepository.updateToolCallMessages(replyId, response.toolCallMessageIds);
  }
}
