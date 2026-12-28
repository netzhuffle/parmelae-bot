import type { Message, Update, User, UserFromGetMe } from '@telegraf/types';
import { TelegramError, type Telegraf } from 'telegraf';
import type { Opts } from 'telegraf/types';
import { z } from 'zod';

import { attachments, content, type Content, type Input } from './telegram-input.js';
import { badRequest, render, validateLength } from './telegram-render.js';

export { inputSchema, messageSchema, type Input } from './telegram-input.js';

type Incoming = Update.MessageUpdate<Message.CommonMessage & Content>;

export const requestSchema = z.object({
  at: z.number(),
  username: z.string(),
  method: z.string(),
  payload: z.unknown(),
  response: z.unknown().optional(),
  error: z
    .object({
      error_code: z.int(),
      description: z.string(),
      parameters: z.object({ retry_after: z.int().optional() }).optional(),
    })
    .optional(),
});

const methods = z.enum([
  'getFile',
  'sendChatAction',
  'sendMessage',
  'sendSticker',
  'sendPhoto',
  'sendDice',
  'sendMessageDraft',
]);
export const rejectionSchema = z.strictObject({
  method: methods,
  code: z.int().min(400).max(599),
  description: z.string().min(1),
  retryAfter: z.int().positive().optional(),
  allowUpdateFailure: z.boolean().optional(),
});
export type Rejection = z.infer<typeof rejectionSchema>;

type Method = 'getMe' | Exclude<Rejection['method'], 'sendMessageDraft'>;
type Call =
  | { [M in Method]: [method: M, payload: Opts<M>] }[Method]
  | [method: 'sendMessageDraft', payload: Opts<'sendMessage'> & { draft_id: number }];

export class AllowedUpdateFailure extends TelegramError {}

export class Telegram {
  readonly messages: Incoming['message'][] = [];
  readonly events: z.infer<typeof requestSchema>[] = [];
  private readonly bots = new Map<string, UserFromGetMe>();
  private readonly rejections: Rejection[] = [];
  private updateId = 0;

  constructor(
    private readonly onViolation: (detail: string) => void,
    private readonly onRequest?: (event: z.infer<typeof requestSchema>) => void,
  ) {}
  private record(event: z.infer<typeof requestSchema>) {
    this.events.push(event);
    this.onRequest?.(event);
  }

  reject(rejection: Rejection) {
    this.rejections.push(rejection);
  }

  check() {
    if (this.rejections.length)
      throw new Error('Unused Telegram rejections ' + JSON.stringify(this.rejections));
  }

  input(input: Input, username?: string): Incoming {
    const message = this.seed(input, username);
    return { update_id: ++this.updateId, message };
  }

  seed(input: Input, username?: string) {
    const { chatId = -42, userId = 2, firstName = 'Alice', replyTo } = input;
    const from =
      username === undefined
        ? { id: userId, first_name: firstName, is_bot: false }
        : this.bots.get(username);
    if (!from) throw new Error('Unknown Telegram bot ' + username);
    return this.deliver(chatId, from, content(input), replyTo);
  }

  configureBot = (bot: Telegraf, username: string): void => {
    const me =
      this.bots.get(username) ??
      ({
        id: this.bots.size ? 1000000 + this.bots.size : 1,
        username,
        first_name: username,
        is_bot: true,
        can_join_groups: true,
        can_read_all_group_messages: true,
        supports_inline_queries: false,
      } as const);
    this.bots.set(username, me);
    bot.botInfo = me;
    const callApi = (async (...args: Call) => {
      const [method, payload] = args;
      const request = { at: Date.now(), username, method, payload };
      try {
        const response = this.respond(me, ...args);
        this.record({ ...request, response: structuredClone(response) });
        return response;
      } catch (error) {
        if (error instanceof TelegramError) this.record({ ...request, error: error.response });
        else {
          this.record(request);
          this.onViolation(String(error));
        }
        throw error;
      }
    }) as typeof bot.telegram.callApi;
    bot.telegram.callApi = callApi;
    bot.use((ctx, next) => {
      ctx.telegram.callApi = callApi;
      return next();
    });
  };

  private respond(me: UserFromGetMe, ...[method, payload]: Call) {
    const index = this.rejections.findIndex((item) => item.method === method);
    if (index >= 0) {
      const [{ code, description, retryAfter, allowUpdateFailure }] = this.rejections.splice(
        index,
        1,
      );
      const RejectionError = allowUpdateFailure ? AllowedUpdateFailure : TelegramError;
      throw new RejectionError({
        error_code: code,
        description,
        parameters: retryAfter ? { retry_after: retryAfter } : undefined,
      });
    }
    switch (method) {
      case 'getMe':
        return me;
      case 'getFile': {
        const file = this.messages
          .flatMap(attachments)
          .find((item) => item.file_id === payload.file_id);
        if (!file) badRequest('invalid file_id');
        return {
          file_id: file.file_id,
          file_unique_id: file.file_unique_id,
          file_path: 'files/' + encodeURIComponent(file.file_id) + '.jpg',
        };
      }
      case 'sendMessageDraft':
        render(payload);
        return true;
      case 'sendChatAction':
        return true;
      case 'sendMessage': {
        const { chat_id, reply_parameters } = payload;
        return this.deliver(Number(chat_id), me, render(payload), reply_parameters?.message_id);
      }
      case 'sendSticker': {
        const { chat_id, sticker, reply_parameters } = payload;
        if (typeof sticker !== 'string') throw new Error('Unsupported Telegram sticker upload');
        return this.deliver(
          Number(chat_id),
          me,
          content({ sticker }),
          reply_parameters?.message_id,
        );
      }
      case 'sendPhoto': {
        const { chat_id, photo, caption, reply_parameters } = payload;
        if (typeof photo !== 'string') throw new Error('Unsupported Telegram photo upload');
        if (caption) validateLength(caption, 1024);
        const fileId = 'sent-photo-' + (this.messages.length + 1);
        return this.deliver(
          Number(chat_id),
          me,
          content({ photo: [{ fileId, width: 1024, height: 1024 }], caption }),
          reply_parameters?.message_id,
        );
      }
      case 'sendDice': {
        const { chat_id, emoji = '🎲', reply_parameters } = payload;
        return this.deliver(
          Number(chat_id),
          me,
          { dice: { emoji, value: 4 } },
          reply_parameters?.message_id,
        );
      }
      default:
        throw new Error('Unsupported Telegram method ' + (method satisfies never));
    }
  }

  private deliver(
    chatId: number,
    from: User,
    body: Content,
    replyTo?: number,
  ): Incoming['message'] {
    const last = this.messages.findLast((message) => message.chat.id === chatId);
    const message: Incoming['message'] = {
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
      ...body,
    };
    if (replyTo !== undefined) {
      const target = this.messages.find((m) => m.chat.id === chatId && m.message_id === replyTo);
      if (!target) badRequest('message to be replied not found');
      message.reply_to_message = { ...target, reply_to_message: undefined };
    }
    this.messages.push(message);
    return structuredClone(message);
  }
}
