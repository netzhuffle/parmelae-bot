import type { MessageEntity } from '@telegraf/types';
import { TelegramError } from 'telegraf';
import type { Opts } from 'telegraf/types';

import type { TelegramRenderableEntity } from '../../src/TelegramMarkdownV2.js';

export function badRequest(description: string): never {
  throw new TelegramError({ error_code: 400, description: 'Bad Request: ' + description });
}

function malformed(): never {
  badRequest("can't parse entities");
}

const formats = new Map(
  Object.entries({
    '*': 'bold',
    _: 'italic',
    __: 'underline',
    '~': 'strikethrough',
    '||': 'spoiler',
    '`': 'code',
  } as const),
);

function markdown(source: string) {
  const stack: { marker: string; offset: number }[] = [];
  const entities: MessageEntity[] = [];
  let text = '';
  for (let i = 0; i < source.length; i++) {
    const char = source.charAt(i);
    if (char === '\\') {
      if (++i === source.length) malformed();
      text += source.charAt(i);
      continue;
    }
    const last = stack.at(-1);
    if (last?.marker === '`' && char !== '`') {
      text += char;
      continue;
    }
    if (
      source.startsWith('```', i) ||
      (source.startsWith('>', i) && (i === 0 || source[i - 1] === '\n')) ||
      (char === '[' && source.includes('](', i))
    ) {
      throw new Error('Unsupported Telegram MarkdownV2 block or link');
    }
    const marker =
      source.startsWith('__', i) || source.startsWith('||', i) ? source.slice(i, i + 2) : char;
    const type = formats.get(marker);
    if (!type) {
      if ('[]()>#+-=|{}.!'.includes(char)) malformed();
      text += char;
      continue;
    }
    i += marker.length - 1;
    if (last?.marker !== marker) {
      stack.push({ marker, offset: text.length });
      continue;
    }
    stack.pop();
    const length = text.length - last.offset;
    if (length) entities.push({ type, offset: last.offset, length });
  }
  if (stack.length) malformed();
  entities.sort((a, b) => a.offset - b.offset || b.length - a.length);
  return { text, entities };
}

export function validateLength(text: string, limit: number) {
  if (!text.trim()) badRequest('message text is empty');
  if (Array.from(text).length > limit) badRequest('message is too long');
}

export function render<E extends TelegramRenderableEntity>(
  payload: Pick<Opts<'sendMessage'>, 'text' | 'parse_mode'> & { entities?: E[] },
) {
  const { parse_mode } = payload;
  let text = payload.text;
  let entities: E[] | MessageEntity[] | undefined = payload.entities;
  if (parse_mode) {
    if (parse_mode !== 'MarkdownV2')
      throw new Error('Unsupported Telegram parse mode ' + parse_mode);
    if (entities) malformed();
    ({ text, entities } = markdown(text));
  }
  validateLength(text, 4096);
  for (const { offset, length } of entities ?? []) {
    const end = offset + length;
    if (
      !Number.isInteger(offset) ||
      !Number.isInteger(length) ||
      offset < 0 ||
      length <= 0 ||
      end > text.length ||
      /[\uDC00-\uDFFF]/.test(text.charAt(offset)) ||
      /[\uDC00-\uDFFF]/.test(text.charAt(end))
    )
      malformed();
  }
  return { text, entities };
}
