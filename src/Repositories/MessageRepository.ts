import assert from 'node:assert/strict';

import { injectable } from 'inversify';

import { Prisma, PrismaClient } from '../generated/prisma/client.js';
import { ChatModel } from '../generated/prisma/models/Chat.js';
import { MessageModel } from '../generated/prisma/models/Message.js';
import { UserModel } from '../generated/prisma/models/User.js';
import {
  MessageWithRelations,
  MessageWithUser,
  MessageWithUserReplyToToolMessagesAndToolCallMessages,
  TelegramMessage,
  TelegramMessageWithRelations,
  UnstoredMessageWithRelations,
} from './Types.js';

const DAY_IN_MILLISECONDS = 24 * 60 * 60 * 1000;

const SEVEN_DAYS_IN_MILLISECONDS = 7 * DAY_IN_MILLISECONDS;

const TELEGRAM_MESSAGE_INCLUDE = {
  include: {
    chat: true,
    from: true,
    replyToMessage: {
      include: {
        from: true,
      },
    },
    newChatMembers: {
      include: {
        user: true,
      },
    },
  },
} satisfies Prisma.MessageDefaultArgs;

const CONVERSATION_MESSAGE_INCLUDE = {
  include: {
    from: true,
    replyToMessage: true,
    toolMessages: true,
    toolCallMessages: {
      include: {
        from: true,
        replyToMessage: true,
        toolMessages: true,
      },
    },
  },
} satisfies Prisma.MessageDefaultArgs;

@injectable()
export class MessageRepository {
  constructor(private readonly prisma: PrismaClient) {}

  /** Returns the full message including user, reply-to, tool messages, and tool call messages relations. */
  async get(id: number): Promise<MessageWithUserReplyToToolMessagesAndToolCallMessages> {
    return this.prisma.message.findUniqueOrThrow({
      where: {
        id,
      },
      ...CONVERSATION_MESSAGE_INCLUDE,
    });
  }

  /** Stores a telegram message and its author. */
  async store(message: UnstoredMessageWithRelations): Promise<TelegramMessageWithRelations> {
    const existingMessage = await this.prisma.message.findUnique({
      where: {
        telegramMessageId_chatId: {
          telegramMessageId: message.telegramMessageId,
          chatId: message.chat.id,
        },
      },
      ...TELEGRAM_MESSAGE_INCLUDE,
    });
    if (existingMessage) {
      this.assertIsTelegramMessageWithRelations(existingMessage);
      return existingMessage;
    }

    const replyToMessage =
      message.replyToMessage && this.isTelegramMessage(message.replyToMessage)
        ? await this.connectReplyToMessage(message.replyToMessage)
        : undefined;
    const databaseMessage = await this.prisma.message.create({
      data: {
        telegramMessageId: message.telegramMessageId,
        chat: this.connectChat(message.chat),
        sentAt: message.sentAt,
        editedAt: message.editedAt,
        text: message.text,
        imageFileId: message.imageFileId,
        stickerFileId: message.stickerFileId,
        replyToMessage: replyToMessage,
        from: this.connectUser(message.from),
        newChatMembers: this.connectNewChatMembers(message),
      },
      ...TELEGRAM_MESSAGE_INCLUDE,
    });
    this.assertIsTelegramMessageWithRelations(databaseMessage);
    return databaseMessage;
  }

  /** Gets the previous message from a chat before the given message id, if there is any. */
  async getPreviousChatMessage(
    chatId: bigint | number,
    beforeMessageId: number,
  ): Promise<MessageWithUserReplyToToolMessagesAndToolCallMessages | null> {
    return this.prisma.message.findFirst({
      where: {
        chatId: chatId,
        id: {
          lt: beforeMessageId,
        },
      },
      orderBy: {
        id: 'desc',
      },
      ...CONVERSATION_MESSAGE_INCLUDE,
    });
  }

  claimOldMessagesForReply(now = Date.now()): Promise<MessageWithUser[]> {
    const setting = 'oldMessageReplyCutoff';
    const cutoff = new Date(now - SEVEN_DAYS_IN_MILLISECONDS);
    return this.prisma.$transaction(async (tx) => {
      const previous = await tx.dateTimeSetting.findUnique({ where: { setting } });
      const start = previous?.dateTime ?? new Date(cutoff.getTime() - DAY_IN_MILLISECONDS);
      if (start >= cutoff) return [];

      await tx.dateTimeSetting.upsert({
        where: { setting },
        create: { setting, dateTime: cutoff },
        update: { dateTime: cutoff },
      });
      return tx.message.findMany({
        where: { sentAt: { gte: start, lt: cutoff } },
        include: { from: true },
      });
    });
  }

  async updateToolCalls(
    messageId: number,
    toolCalls: Prisma.InputJsonValue,
    responses: { toolCallId: string; text: string }[],
  ): Promise<void> {
    await this.prisma.message.update({
      where: { id: messageId },
      data: { toolCalls, toolMessages: { create: responses } },
      select: { id: true },
    });
  }

  /**
   * Links a final response message to its associated tool call messages.
   * @param finalResponseMessageId - The ID of the final response message.
   * @param toolCallMessageIds - The IDs of the tool call messages to link.
   */
  async updateToolCallMessages(
    finalResponseMessageId: number,
    toolCallMessageIds: number[],
  ): Promise<void> {
    if (toolCallMessageIds.length === 0) {
      return;
    }

    await this.prisma.message.update({
      where: { id: finalResponseMessageId },
      data: {
        toolCallMessages: {
          connect: toolCallMessageIds.map((id) => ({ id })),
        },
      },
    });
  }

  private connectChat(chat: ChatModel): Prisma.ChatCreateNestedOneWithoutMessagesInput {
    return {
      connectOrCreate: {
        where: {
          id: chat.id,
        },
        create: {
          ...chat,
        },
      },
    };
  }

  private connectUser(user: UserModel): Prisma.UserCreateNestedOneWithoutMessagesInput {
    return {
      connectOrCreate: {
        where: {
          id: user.id,
        },
        create: {
          ...user,
        },
      },
    };
  }

  private connectNewChatMembers(
    message: UnstoredMessageWithRelations,
  ): Prisma.ChatEntryMessagesUsersCreateNestedManyWithoutMessageInput | undefined {
    if (message.newChatMembers.length === 0) {
      return undefined;
    }

    return {
      create: message.newChatMembers.map(({ user }) => ({
        user: this.connectUser(user),
      })),
    };
  }

  private async connectReplyToMessage(
    message: Omit<TelegramMessage, 'id'>,
  ): Promise<Prisma.MessageCreateNestedOneWithoutRepliesInput | undefined> {
    const replyToMessage = await this.prisma.message.findUnique({
      where: {
        telegramMessageId_chatId: {
          telegramMessageId: message.telegramMessageId,
          chatId: message.chatId,
        },
      },
    });

    if (!replyToMessage) {
      return undefined;
    }

    return {
      connect: {
        id: replyToMessage.id,
      },
    };
  }

  private isTelegramMessage(message: Omit<MessageModel, 'id'>): message is TelegramMessage {
    return message.telegramMessageId !== null;
  }

  private assertIsTelegramMessageWithRelations(
    message: MessageWithRelations,
  ): asserts message is TelegramMessageWithRelations {
    assert(this.isTelegramMessage(message));
    assert(!message.replyToMessage || this.isTelegramMessage(message.replyToMessage));
  }
}
