import assert from 'assert';

import { injectable } from 'inversify';

import { AllowlistedReplyStrategy } from '../AllowlistedReplyStrategy.js';
import { parseCommand } from '../Command.js';
import { CommandService } from '../CommandService.js';
import { Config } from '../Config.js';
import { MessageModel } from '../generated/prisma/models/Message.js';
import { TelegramMessage } from '../Repositories/Types.js';
import { TelegramService } from '../TelegramService.js';

/** Executes commands written as /xyz@BotName in allowlisted chats. */
@injectable()
export class CommandReplyStrategy extends AllowlistedReplyStrategy {
  constructor(
    private readonly command: CommandService,
    config: Config,
    private readonly telegram: TelegramService,
  ) {
    super(config);
  }

  willHandleAllowlisted(message: MessageModel): boolean {
    const name = parseCommand(message.text);
    return name !== undefined && name !== 'comment';
  }

  async handle(message: TelegramMessage): Promise<void> {
    const name = parseCommand(message.text);
    assert(name !== undefined && name !== 'comment');
    const reply = this.command.execute(name);
    await this.telegram.replyBotText(reply, message);
  }
}
