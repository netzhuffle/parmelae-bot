import { inject, injectable } from 'inversify';

import { MessageRepository } from './Repositories/MessageRepository.js';
import {
  MessageWithUserAndToolMessages,
  MessageWithUserReplyToAndToolMessages,
  MessageWithUserReplyToToolMessagesAndToolCallMessages,
} from './Repositories/Types.js';

@injectable()
export class MessageHistoryService {
  constructor(
    @inject(MessageRepository) private readonly messageRepository: Pick<
      MessageRepository,
      'get' | 'getPreviousChatMessage'
    >,
  ) {}

  /**
   * Returns the message and a specified number of preceding messages.
   *
   * Preceding message is the message replied to, or if it is not a reply, then the message last written before in the
   * same chat, if there is one.
   * @param toMessageId - The message id to find history to.
   * @param messageCount - The number of messages to return.
   * @return History, from oldest to newest, including the message requested the history for.
   */
  async getHistory(
    toMessageId: number,
    messageCount: number,
  ): Promise<MessageWithUserAndToolMessages[]> {
    const message = await this.messageRepository.get(toMessageId);
    const messageWithToolCallMessages = this.expandMessageWithToolCallMessages(message);
    return this.getHistoryForMessages([...messageWithToolCallMessages], messageCount);
  }

  private async getHistoryForMessages(
    messages: MessageWithUserReplyToAndToolMessages[],
    totalCount: number,
  ): Promise<MessageWithUserReplyToAndToolMessages[]> {
    if (messages.length >= totalCount) {
      return messages;
    }

    const oldestMessage = messages[0];

    if (oldestMessage.replyToMessage) {
      const messageRepliedTo = await this.messageRepository.get(oldestMessage.replyToMessage.id);
      const messageRepliedToAndToolCallMessages =
        this.expandMessageWithToolCallMessages(messageRepliedTo);
      return this.getHistoryForMessages(
        [...messageRepliedToAndToolCallMessages, ...messages],
        totalCount,
      );
    }

    const precedingMessage = await this.messageRepository.getPreviousChatMessage(
      oldestMessage.chatId,
      oldestMessage.id,
    );
    if (precedingMessage) {
      const precedingMessageAndToolCallMessages =
        this.expandMessageWithToolCallMessages(precedingMessage);
      return this.getHistoryForMessages(
        [...precedingMessageAndToolCallMessages, ...messages],
        totalCount,
      );
    }

    return messages;
  }

  private expandMessageWithToolCallMessages(
    message: MessageWithUserReplyToToolMessagesAndToolCallMessages,
  ): MessageWithUserReplyToAndToolMessages[] {
    const expandedMessages: MessageWithUserReplyToAndToolMessages[] = [];

    if (message.toolCallMessages.length > 0) {
      const sortedToolCallMessages = message.toolCallMessages.toSorted((a, b) => a.id - b.id);

      expandedMessages.push(...sortedToolCallMessages);
    }

    expandedMessages.push(message);

    return expandedMessages;
  }
}
