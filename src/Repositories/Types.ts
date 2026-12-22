import {
  MessageModel,
  MessageDefaultArgs,
  MessageGetPayload,
} from '../generated/prisma/models/Message.js';

interface HasTelegramMessageId {
  telegramMessageId: NonNullable<MessageModel['telegramMessageId']>;
}

export type TelegramMessage = MessageModel & HasTelegramMessageId;

const MESSAGE_WITH_RELATIONS = {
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
} satisfies MessageDefaultArgs;

export type MessageWithRelations = MessageGetPayload<typeof MESSAGE_WITH_RELATIONS>;

export type TelegramMessageWithRelations = MessageWithRelations &
  HasTelegramMessageId & {
    replyToMessage: (MessageWithRelations['replyToMessage'] & HasTelegramMessageId) | null;
  };

export type UnstoredMessageWithRelations = Omit<MessageWithRelations, 'id' | 'replyToMessage'> &
  HasTelegramMessageId & {
    replyToMessage: (Omit<MessageModel, 'id'> & HasTelegramMessageId) | null;
  };

const MESSAGE_WITH_USER_RELATION = {
  include: {
    from: true,
  },
} satisfies MessageDefaultArgs;

export type MessageWithUser = MessageGetPayload<typeof MESSAGE_WITH_USER_RELATION>;

const MESSAGE_WITH_REPLY_TO_RELATION = {
  include: {
    replyToMessage: true,
  },
} satisfies MessageDefaultArgs;

export type TelegramMessageWithReplyTo = MessageGetPayload<typeof MESSAGE_WITH_REPLY_TO_RELATION> &
  HasTelegramMessageId;

const MESSAGE_WITH_USER_AND_TOOL_MESSAGES = {
  include: {
    from: true,
    toolMessages: true,
  },
} satisfies MessageDefaultArgs;

export type MessageWithUserAndToolMessages = MessageGetPayload<
  typeof MESSAGE_WITH_USER_AND_TOOL_MESSAGES
>;

const MESSAGE_WITH_USER_REPLY_TO_AND_TOOL_MESSAGES = {
  include: {
    from: true,
    replyToMessage: true,
    toolMessages: true,
  },
} satisfies MessageDefaultArgs;

export type MessageWithUserReplyToAndToolMessages = MessageGetPayload<
  typeof MESSAGE_WITH_USER_REPLY_TO_AND_TOOL_MESSAGES
>;

const MESSAGE_WITH_USER_REPLY_TO_TOOL_MESSAGES_AND_TOOL_CALL_MESSAGES = {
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
} satisfies MessageDefaultArgs;

export type MessageWithUserReplyToToolMessagesAndToolCallMessages = MessageGetPayload<
  typeof MESSAGE_WITH_USER_REPLY_TO_TOOL_MESSAGES_AND_TOOL_CALL_MESSAGES
>;
