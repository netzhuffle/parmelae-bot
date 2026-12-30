import { injectable } from 'inversify';

import { BotIdentityContext } from '../BotIdentityContext.js';
import { ChatGptAgentService } from '../ChatGptAgentService.js';
import { Config } from '../Config.js';
import { ConversationService } from '../ConversationService.js';
import type { TelegramMessageWithRelations } from '../Repositories/Types.js';
import { StreamingTextSink } from '../StreamingTextSink.js';
import type { AnnounceToolCall } from '../ToolCallAnnouncement.js';
import { Identity } from './Identities/Identity.js';
import { SchiParmelaeIdentity } from './Identities/SchiParmelaeIdentity.js';

export interface GeneratedReplyRequest {
  trigger: TelegramMessageWithRelations;
  conversationEndpointId: number;
}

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
    { trigger, conversationEndpointId }: GeneratedReplyRequest,
    announceToolCall: AnnounceToolCall,
    streamSink: StreamingTextSink,
  ): Promise<ReplyGeneratorResponse> {
    const identity = this.getIdentityForChat(trigger.chatId);
    const botContext: BotIdentityContext = {
      username: this.config.primaryBot.username,
    };
    const conversation = await this.conversation.getConversation(
      conversationEndpointId,
      identity.conversationLength,
      botContext,
    );
    const completion = await this.chatGptAgent.generate(
      trigger,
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
