import { z } from 'zod';

import { externalCallsSchema, externalPlanSchema } from './external.js';
import { commandSchema, minecraftSchema } from './minecraft.js';
import { planSchema, turnSchema, responseSchema } from './model.js';
import { inputSchema, messageSchema, rejectionSchema, requestSchema } from './telegram.js';

export const actionSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('ready') }),
  z.strictObject({ type: z.literal('manual') }),
  z.strictObject({ type: z.literal('answer'), id: z.int().positive(), response: responseSchema }),
  z.strictObject({ type: z.literal('external'), steps: externalPlanSchema }),
  z.strictObject({ type: z.literal('minecraft'), step: minecraftSchema }),
  z.strictObject({ type: z.literal('reject'), rejection: rejectionSchema }),
  z.strictObject({ type: z.literal('plan'), steps: planSchema }),
  z.strictObject({ type: z.literal('random'), value: z.number().gte(0).lt(1) }),
  z.strictObject({ type: z.literal('advance'), milliseconds: z.int().nonnegative() }),
  z.strictObject({ type: z.literal('restart') }),
  z.strictObject({ type: z.literal('redeliver') }),
  z.strictObject({ type: z.literal('seed'), input: inputSchema, username: z.string().optional() }),
  z.strictObject({ type: z.literal('send'), input: inputSchema, username: z.string().optional() }),
  z.strictObject({ type: z.literal('inspect') }),
  z.strictObject({ type: z.literal('close') }),
]);
export type Action = z.infer<typeof actionSchema>;

const stored = z.object({
  id: z.int(),
  telegramMessageId: z.int().nullable(),
  imageFileId: z.string().nullable(),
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
export const snapshotSchema = z.object({
  progress,
  messages: z.array(messageSchema),
  events: z.array(requestSchema),
  history: z.array(stored),
  commands: z.array(commandSchema),
  external: externalCallsSchema,
  turns: z.array(turnSchema),
  reminders: z.array(
    z.object({ chatId: z.string(), fromId: z.string(), text: z.string(), sendAt: z.int() }),
  ),
});

export const receiptSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('ready'), id: z.string(), now: z.number() }),
  z.object({ type: z.literal('external'), call: externalCallsSchema.element }),
  z.object({ type: z.literal('command'), command: commandSchema }),
  z.object({ type: z.literal('telegram'), event: requestSchema }),
  z.object({ type: z.literal('model'), turn: turnSchema }),
  ...progress.options,
  z.object({ type: z.literal('snapshot'), state: snapshotSchema }),
  z.object({ type: z.literal('closed') }),
  z.object({ type: z.literal('failed'), detail: z.string(), state: snapshotSchema.optional() }),
]);
export type Receipt = z.infer<typeof receiptSchema>;

export const cliResultSchema = z.object({
  id: z.string(),
  evidenceDir: z.string(),
  receipt: receiptSchema,
});
