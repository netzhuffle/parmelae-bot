import { injectable } from 'inversify';

import { BotIdentityContext } from '../BotIdentityContext.js';
import { ChatGptAgentService } from '../ChatGptAgentService.js';
import { Config } from '../Config.js';
import { ConversationService } from '../ConversationService.js';
import type { TelegramMessage } from '../Repositories/Types.js';
import { StreamingTextSink } from '../StreamingTextSink.js';
import type { AnnounceToolCall } from '../ToolCallAnnouncement.js';
import { Identity } from './Identities/Identity.js';
import { SchiParmelaeIdentity } from './Identities/SchiParmelaeIdentity.js';

export interface ReplyGeneratorResponse {
  text: string;
  toolCallMessageIds: number[];
}

@injectable()
export class ReplyGenerator {
  constructor(
    private readonly chatGptAgent: ChatGptAgentService,
    private readonly conversation: ConversationService,
    private readonly config: Config,
    private readonly schiParmelaeIdentity: SchiParmelaeIdentity,
  ) {}

  async generate(
    message: TelegramMessage,
    announceToolCall: AnnounceToolCall,
    streamSink?: StreamingTextSink,
    conversationMessageId = message.id,
  ): Promise<ReplyGeneratorResponse> {
    const identity = this.getIdentityForChat(message.chatId);
    const botContext: BotIdentityContext = {
      username: this.config.primaryBot.username,
    };
    const conversation = await this.conversation.getConversation(
      conversationMessageId,
      identity.conversationLength,
      botContext,
    );
    const completion = await this.chatGptAgent.generate(
      message,
      conversation,
      announceToolCall,
      identity,
      streamSink,
    );
    return {
      text: completion.message.content,
      toolCallMessageIds: completion.toolCallMessageIds,
    };
  }

  private getIdentityForChat(chatId: bigint): Identity {
    return this.config.identityByChatId.get(chatId) ?? this.schiParmelaeIdentity;
  }
}
