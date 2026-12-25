import { z } from 'zod';

import { planSchema, turnSchema, responseSchema } from './model.js';
import { inputSchema } from './telegram.js';

export const actionSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('ready') }),
  z.strictObject({ type: z.literal('manual') }),
  z.strictObject({ type: z.literal('answer'), id: z.int().positive(), response: responseSchema }),
  z.strictObject({ type: z.literal('plan'), steps: planSchema }),
  z.strictObject({ type: z.literal('random'), value: z.number().gte(0).lt(1) }),
  z.strictObject({ type: z.literal('advance'), milliseconds: z.int().nonnegative() }),
  z.strictObject({ type: z.literal('restart') }),
  z.strictObject({ type: z.literal('send'), input: inputSchema }),
  z.strictObject({ type: z.literal('inspect') }),
  z.strictObject({ type: z.literal('close') }),
]);
export type Action = z.infer<typeof actionSchema>;

const message = z.object({
  message_id: z.int(),
  date: z.int(),
  chat: z.object({ id: z.int() }),
  from: z.object({ id: z.int(), is_bot: z.boolean(), first_name: z.string() }),
  reply_to_message: z.object({ message_id: z.int() }).optional(),
  text: z.string(),
});
const stored = z.object({
  id: z.int(),
  telegramMessageId: z.int().nullable(),
  chatId: z.string(),
  fromId: z.string(),
  text: z.string(),
  replyToMessageId: z.int().nullable(),
  toolCalls: z.unknown(),
  toolMessages: z.array(
    z.object({ id: z.int(), messageId: z.int(), toolCallId: z.string(), text: z.string() }),
  ),
  messageAfterToolCallsId: z.int().nullable(),
});
const progress = z.discriminatedUnion('type', [
  z.object({ type: z.literal('settled') }),
  z.object({ type: z.literal('waiting'), model: z.array(z.int()), clock: z.array(z.int()) }),
]);
export type Progress = z.infer<typeof progress>;
const snapshot = z.object({
  progress,
  messages: z.array(message),
  events: z.array(
    z.object({
      at: z.number(),
      username: z.string(),
      method: z.string(),
      payload: z.unknown(),
    }),
  ),
  history: z.array(stored),
  turns: z.array(turnSchema),
  reminders: z.array(
    z.object({ chatId: z.string(), fromId: z.string(), text: z.string(), sendAt: z.int() }),
  ),
});

export const receiptSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('ready'), id: z.string(), now: z.number() }),
  z.object({ type: z.literal('model'), turn: turnSchema }),
  ...progress.options,
  z.object({ type: z.literal('snapshot'), state: snapshot }),
  z.object({ type: z.literal('closed') }),
  z.object({ type: z.literal('failed'), detail: z.string(), state: snapshot.optional() }),
]);
export type Receipt = z.infer<typeof receiptSchema>;
