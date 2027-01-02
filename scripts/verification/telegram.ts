import type { Message, Update, User, UserFromGetMe } from '@telegraf/types';
import { TelegramError, type Telegraf } from 'telegraf';
import { z } from 'zod';

import type { TelegramApi, TelegramPayloads } from '../../src/TelegramApi.js';
import {
  attachments,
  content,
  photoContent,
  stickerContent,
  type Content,
  type Input,
} from './telegram-input.js';
import { badRequest, render, validateLength } from './telegram-render.js';

export { inputSchema, messageSchema, type Input } from './telegram-input.js';

type Envelope = Update.New & Update.NonChannel & Message.ServiceMessage;
type Incoming = Update.AbstractUpdate & {
  message: Envelope &
    Content & { reply_to_message?: Envelope & Content & { reply_to_message?: never } };
};

// Offline fixtures include partial attachments and newer Telegram message variants.
declare module 'telegraf' {
  interface Telegraf {
    handleUpdate(update: Update | Incoming): Promise<void>;
  }
}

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

type Responses = {
  [M in keyof TelegramApi]?: (payload: TelegramPayloads[M]) => ReturnType<TelegramApi[M]>;
};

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
    const responses = this.responses(me);
    const callApi = async <M extends keyof TelegramApi>(
      method: M,
      payload: TelegramPayloads[M],
    ) => {
      const request = { at: Date.now(), username, method, payload };
      try {
        this.checkRejection(method);
        const respond = responses[method];
        if (!respond) throw new Error('Unsupported Telegram method ' + method);
        const response = respond(payload);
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
    };
    bot.telegram.callApi = callApi;
    bot.use((ctx, next) => {
      ctx.telegram.callApi = callApi;
      return next();
    });
  };

  private checkRejection(method: keyof TelegramApi) {
    for (const [index, rejection] of this.rejections.entries()) {
      if (rejection.method !== method) continue;
      this.rejections.splice(index, 1);
      const { code, description, retryAfter, allowUpdateFailure } = rejection;
      const RejectionError = allowUpdateFailure ? AllowedUpdateFailure : TelegramError;
      throw new RejectionError({
        error_code: code,
        description,
        parameters: retryAfter ? { retry_after: retryAfter } : undefined,
      });
    }
  }

  private responses(me: UserFromGetMe): Responses {
    return {
      getMe: () => me,
      getFile: (payload) => {
        const file = this.messages
          .flatMap(attachments)
          .find((item) => item.file_id === payload.file_id);
        if (!file) badRequest('invalid file_id');
        return {
          file_id: file.file_id,
          file_unique_id: file.file_unique_id,
          file_path: 'files/' + encodeURIComponent(file.file_id) + '.jpg',
        };
      },
      sendMessageDraft: (payload) => {
        render(payload);
        return true;
      },
      sendChatAction: () => true,
      sendMessage: (payload) => {
        const { chat_id, reply_parameters } = payload;
        return this.deliver(Number(chat_id), me, render(payload), reply_parameters?.message_id);
      },
      sendSticker: (payload) => {
        const { chat_id, sticker, reply_parameters } = payload;
        if (typeof sticker !== 'string') throw new Error('Unsupported Telegram sticker upload');
        return this.deliver(
          Number(chat_id),
          me,
          stickerContent({ sticker }),
          reply_parameters?.message_id,
        );
      },
      sendPhoto: (payload) => {
        const { chat_id, photo, caption, reply_parameters } = payload;
        if (
          typeof photo !== 'string' &&
          (!('source' in photo) || !Buffer.isBuffer(photo.source) || photo.source.length === 0)
        ) {
          throw new Error('Unsupported Telegram photo upload');
        }
        if (caption) validateLength(caption, 1024);
        const fileId = 'sent-photo-' + (this.messages.length + 1);
        return this.deliver(
          Number(chat_id),
          me,
          photoContent({ photo: [{ fileId, width: 1024, height: 1024 }], caption }),
          reply_parameters?.message_id,
        );
      },
      sendDice: (payload) => {
        const { chat_id, emoji = '🎲', reply_parameters } = payload;
        return this.deliver(
          Number(chat_id),
          me,
          { dice: { emoji, value: 4 } },
          reply_parameters?.message_id,
        );
      },
    } satisfies Required<Pick<Responses, 'getMe' | Rejection['method']>>;
  }

  private deliver<T extends Content>(
    chatId: number,
    from: User,
    body: T,
    replyTo?: number,
  ): Envelope & T {
    const last = this.messages.findLast((message) => message.chat.id === chatId);
    const envelope: Envelope = {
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
    };
    let reply: Incoming['message']['reply_to_message'];
    if (replyTo !== undefined) {
      const target = this.messages.find((m) => m.chat.id === chatId && m.message_id === replyTo);
      if (!target) badRequest('message to be replied not found');
      reply = { ...target, reply_to_message: undefined };
    }
    const message = { ...envelope, ...body, ...(reply && { reply_to_message: reply }) };
    this.messages.push(message);
    return structuredClone(message);
  }
}
