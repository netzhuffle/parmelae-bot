#!/usr/bin/env bun
import assert from 'node:assert/strict';

import { CommandService } from '../../../src/CommandService';
import type { Config } from '../../../src/Config.js';
import type { ReplyGenerator } from '../../../src/MessageGenerators/ReplyGenerator.js';
import { CommandReplyStrategy } from '../../../src/ReplyStrategies/CommandReplyStrategy';
import type { TelegramMessageWithRelations } from '../../../src/Repositories/Types.js';
import type { TelegramService } from '../../../src/TelegramService.js';

const replies: string[] = [];
const message = { chatId: -1n, text: '', replyToMessage: null };
const telegram = {
  async replyBotText(text: string, target: unknown) {
    assert.equal(target, message);
    replies.push(text);
  },
};
const generator = {
  generate() {
    throw Error('Unexpected AI request');
  },
};
const strategy = new CommandReplyStrategy(
  new CommandService(generator as unknown as ReplyGenerator),
  { chatAllowlist: [-1n] } as unknown as Config,
  telegram as unknown as TelegramService,
);
for (const [name, expected] of [
  ['info', 'aktuellen Status von Minecraft'],
  ['comment', 'in einer Antwort auf einen Text'],
  ['unknown', 'Dieses Kommando ist unbekannt'],
] as const) {
  message.text = '/' + name + '@TestBot';
  replies.length = 0;
  console.log('Input', message.text);
  assert(strategy.willHandle(message as TelegramMessageWithRelations));
  await strategy.handle(message as TelegramMessageWithRelations);
  console.log('Replies', JSON.stringify(replies));
  assert.equal(replies.length, 1);
  assert(replies[0].includes(expected));
  assert.equal(
    strategy.willHandle({ ...message, chatId: -2n } as TelegramMessageWithRelations),
    false,
  );
  console.log('Denied chat skipped');
}
