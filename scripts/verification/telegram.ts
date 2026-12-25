import type { Message, Update, User } from '@telegraf/types';
import { TelegramError, type Telegraf } from 'telegraf';
import type { Opts } from 'telegraf/types';
import { z } from 'zod';

export const inputSchema = z.strictObject({
  text: z.string().min(1),
  chatId: z.int().optional(),
  userId: z.int().positive().optional(),
  firstName: z.string().min(1).optional(),
  replyTo: z.int().positive().optional(),
});
export type Input = z.infer<typeof inputSchema>;

type TextUpdate = Update.MessageUpdate<Message.TextMessage>;

interface Request {
  at: number;
  username: string;
  method: string;
  payload: unknown;
}

export class Telegram {
  readonly messages: TextUpdate['message'][] = [];
  readonly events: Request[] = [];
  private updateId = 0;

  constructor(private readonly onViolation: (detail: string) => void) {}

  input({ text, chatId = -42, userId = 2, firstName = 'Alice', replyTo }: Input): TextUpdate {
    const from = { id: userId, first_name: firstName, is_bot: false };
    const command = text.match(/^\/[\w]+(?:@\w+)?(?=\s|$)/)?.[0];
    const message = this.deliver(
      chatId,
      from,
      text,
      replyTo,
      command ? [{ type: 'bot_command', offset: 0, length: command.length }] : undefined,
    );
    return { update_id: ++this.updateId, message };
  }

  configureBot = (bot: Telegraf, username: string): void => {
    const me = {
      id: 1,
      username,
      first_name: username,
      is_bot: true,
      can_join_groups: true,
      can_read_all_group_messages: true,
      supports_inline_queries: false,
    } as const;
    bot.botInfo = me;
    const callApi = (async (method: string, payload: unknown) => {
      this.events.push({ at: Date.now(), username, method, payload });
      switch (method) {
        case 'getMe':
          return me;
        case 'sendMessageDraft':
        case 'sendChatAction':
          return true;
        case 'sendMessage': {
          const { chat_id, text, reply_parameters, entities } = payload as Opts<'sendMessage'>;
          return this.deliver(Number(chat_id), me, text, reply_parameters?.message_id, entities);
        }
        default: {
          const detail = 'Unsupported Telegram method ' + method;
          this.onViolation(detail);
          throw new Error(detail);
        }
      }
    }) as typeof bot.telegram.callApi;
    bot.telegram.callApi = callApi;
    bot.use((ctx, next) => {
      ctx.telegram.callApi = callApi;
      return next();
    });
  };

  private deliver(
    chatId: number,
    from: User,
    text: string,
    replyTo?: number,
    entities?: Message.TextMessage['entities'],
  ): TextUpdate['message'] {
    const last = this.messages.findLast((message) => message.chat.id === chatId);
    const message: TextUpdate['message'] = {
      message_id: (last?.message_id ?? 0) + 1,
      date: Math.floor(Date.now() / 1000),
      chat:
        last?.chat ??
        (chatId < 0
          ? { id: chatId, type: 'group', title: 'Team' }
          : {
              id: chatId,
              type: 'private',
              first_name: from.first_name,
            }),
      from,
      text,
      entities,
    };
    if (replyTo !== undefined) {
      const target = this.messages.find((m) => m.chat.id === chatId && m.message_id === replyTo);
      if (!target)
        throw new TelegramError({
          error_code: 400,
          description: 'Bad Request: message to be replied not found',
        });
      message.reply_to_message = { ...target, reply_to_message: undefined };
    }
    this.messages.push(message);
    return structuredClone(message);
  }
}
