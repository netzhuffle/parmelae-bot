import { AIMessage, MessageContent, ToolMessage } from '@langchain/core/messages';
import type { ToolCall } from '@langchain/core/messages/tool';
import { injectable } from 'inversify';
import { z } from 'zod';

import {
  BotIdentityContext,
  validateBotIdentityContext,
  normalizeUsername,
} from './BotIdentityContext.js';
import { ChatGptService } from './ChatGptService.js';
import { Conversation } from './Conversation.js';
import { MessageHistoryService } from './MessageHistoryService.js';
import type { MessageWithUserAndToolMessages } from './Repositories/Types.js';
import { renderTelegramMarkdownSource } from './TelegramMarkdownSource.js';
import { TelegramService } from './TelegramService.js';
import { formatToolCallAnnouncement } from './ToolCallAnnouncement.js';

const storedToolCalls = z.array(
  z.looseObject({
    id: z.string().optional(),
    name: z.string(),
    args: z.record(z.string(), z.unknown()),
    type: z.literal('tool_call').optional(),
  }),
);

@injectable()
export class ConversationService {
  constructor(
    private readonly messageHistory: MessageHistoryService,
    private readonly telegram: TelegramService,
  ) {}

  /**
   * Return the conversation for the given message id, up to this message.
   *
   * Requires explicit bot identity context to ensure correct assistant message
   * classification in multi-bot scenarios. Uses case-insensitive username
   * comparison as per Telegram standards.
   *
   * @param messageId - The message ID to build conversation up to
   * @param messageCount - Maximum number of messages to include
   * @param respondingBot - The bot context for identifying assistant messages
   */
  async getConversation(
    messageId: number,
    messageCount: number,
    respondingBot: BotIdentityContext,
  ): Promise<Conversation> {
    validateBotIdentityContext(respondingBot);
    const historyMessages = await this.messageHistory.getHistory(messageId, messageCount);

    const allMessages = (
      await Promise.all(
        historyMessages.map(async (message) => {
          if (this.shouldSkipMessage(message)) {
            return [];
          }

          if (this.isAssistantMessage(message, respondingBot)) {
            return this.processAssistantMessage(message);
          }

          const content = await this.buildMessageContent(message);
          const userMessage = this.processUserMessage(message, content);
          return [userMessage];
        }),
      )
    ).flat();

    return new Conversation(allMessages);
  }

  private shouldSkipMessage(message: MessageWithUserAndToolMessages): boolean {
    if (message.toolCalls) {
      return false;
    }

    return (
      message.imageFileId === null &&
      (!message.text || message.text.length >= ChatGptService.MAX_INPUT_TEXT_LENGTH)
    );
  }

  private async buildMessageContent(
    message: MessageWithUserAndToolMessages,
  ): Promise<MessageContent> {
    if (message.imageFileId !== null) {
      const content: MessageContent = [
        {
          type: 'image_url',
          image_url: {
            url: await this.telegram.getFileUrl(message.imageFileId),
          },
        },
      ];

      if (message.text) {
        content.push({
          type: 'text',
          text: message.text,
        });
      }

      return content;
    }

    return message.text;
  }

  private isAssistantMessage(
    message: MessageWithUserAndToolMessages,
    respondingBot: BotIdentityContext,
  ): boolean {
    return (
      message.from.isBot &&
      normalizeUsername(message.from.username ?? '') ===
        normalizeUsername(respondingBot.username) &&
      // OpenAI API does not allow image content in assistant messages.
      message.imageFileId === null
    );
  }

  private processAssistantMessage(
    message: MessageWithUserAndToolMessages,
  ): (AIMessage | ToolMessage)[] {
    const messages: (AIMessage | ToolMessage)[] = [];

    const calls = message.toolCalls ? this.parseToolCalls(message.toolCalls) : null;
    const content = calls?.length
      ? this.extractAIMessageContent(message.text, calls)
      : message.text;
    messages.push(new AIMessage({ content, tool_calls: calls ?? undefined }));

    const toolMessages = this.createToolMessages(message.toolMessages);
    messages.push(...toolMessages);

    return messages;
  }

  private processUserMessage(
    message: MessageWithUserAndToolMessages,
    content: MessageContent,
  ): ReturnType<typeof ChatGptService.createUserChatMessage> {
    return ChatGptService.createUserChatMessage(
      message.from.username ?? message.from.firstName,
      content,
    );
  }

  private parseToolCalls(toolCalls: unknown): ToolCall[] | null {
    try {
      const parsed: unknown = typeof toolCalls === 'string' ? JSON.parse(toolCalls) : toolCalls;
      return storedToolCalls.safeParse(parsed).data ?? null;
    } catch (error) {
      console.warn('Failed to parse tool calls JSON:', error);
      return null;
    }
  }

  private createToolMessages(
    toolMessages: MessageWithUserAndToolMessages['toolMessages'],
  ): ToolMessage[] {
    return toolMessages.map(
      (toolMessage) =>
        new ToolMessage({
          tool_call_id: toolMessage.toolCallId,
          content: toolMessage.text,
        }),
    );
  }

  private extractAIMessageContent(text: string, calls: ToolCall[]): string {
    if (!text.trim()) return '';

    for (const format of ['plain', 'quoted'] as const) {
      const announcement = formatToolCallAnnouncement(calls, format);
      if (!announcement) break;
      for (const candidate of [announcement, renderTelegramMarkdownSource(announcement)]) {
        if (text === candidate) return '';
        const suffix = `\n${candidate}`;
        if (text.endsWith(suffix)) {
          const content = text.slice(0, -suffix.length);
          return content.trim() ? content : '';
        }
      }
    }
    return text;
  }
}
