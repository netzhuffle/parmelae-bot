import { injectable } from 'inversify';

import { type GeneratedReplyRequest, ReplyGenerator } from './MessageGenerators/ReplyGenerator.js';
import { MessageRepository } from './Repositories/MessageRepository.js';
import { TelegramService } from './TelegramService.js';

@injectable()
export class GeneratedReplyDelivery {
  constructor(
    private readonly telegram: TelegramService,
    private readonly replyGenerator: ReplyGenerator,
    private readonly messageRepository: MessageRepository,
  ) {}

  async deliver(request: GeneratedReplyRequest): Promise<void> {
    const { chatId, telegramMessageId } = request.trigger;
    void this.telegram.sendTyping(chatId);
    const session = this.telegram.createModelTextSession(chatId, telegramMessageId);
    const response = await this.replyGenerator.generate(
      request,
      (text) => this.telegram.send(text, chatId),
      session,
    );
    const replyId = await session.sendFinalText(response.text);
    await this.messageRepository.updateToolCallMessages(replyId, response.toolCallMessageIds);
  }
}
