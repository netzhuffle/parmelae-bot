import type { FmtString } from 'telegraf/format';
import type { Convenience, Message, Opts, Telegram as Methods } from 'telegraf/types';

import type { TelegramRenderableEntity } from './TelegramMarkdownV2.js';

export interface SendMessageDraftPayload {
  chat_id: string;
  draft_id: number;
  text: string;
  entities?: TelegramRenderableEntity[];
  parse_mode?: 'MarkdownV2';
}

export type TelegramApi = Methods & {
  sendMessageDraft(payload: SendMessageDraftPayload): true;
};
export type TelegramPayloads = { [M in keyof Methods]: Opts<M> } & {
  sendMessageDraft: SendMessageDraftPayload;
};

// Telegraf 4.16 predates drafts, date_time and expandable_blockquote.
declare module 'telegraf' {
  interface Telegram {
    callApi<M extends keyof TelegramApi>(
      method: M,
      payload: TelegramPayloads[M],
      options?: {
        signal?: {
          readonly aborted: boolean;
          addEventListener(type: 'abort', listener: () => void): void;
          removeEventListener(type: 'abort', listener: () => void): void;
        };
      },
    ): Promise<ReturnType<TelegramApi[M]>>;
    sendMessage(
      chatId: string | number,
      text: string | FmtString,
      extra?: Omit<Convenience.ExtraReplyMessage, 'entities'> & {
        entities?: TelegramRenderableEntity[];
      },
    ): Promise<Message.TextMessage>;
  }
}
