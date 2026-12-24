import assert from 'assert';

import type * as Typegram from '@telegraf/types';
import { injectable } from 'inversify';
import type { Context } from 'telegraf';
import { message as messageFilter } from 'telegraf/filters';

import { BackgroundTasks } from './BackgroundTasks.js';
import { BotManager } from './BotManager.js';
import { Config } from './Config.js';
import { ErrorService } from './ErrorService.js';
import { PrismaClient } from './generated/prisma/client.js';
import { MessageStorageService } from './MessageStorageService.js';
import { OldMessageReplyService } from './OldMessageReplyService.js';
import { ReplyStrategyFinder } from './ReplyStrategyFinder.js';
import { ScheduledMessageRepository } from './Repositories/ScheduledMessageRepository.js';
import { ScheduledMessageService } from './ScheduledMessageService.js';
import { TelegramMessageService } from './TelegramMessageService.js';
import { TelegramPollingHealthService } from './TelegramPollingHealthService.js';
import { TelegramPollingSupervisor } from './TelegramPollingSupervisor.js';

@injectable()
export class Bot {
  private readonly handling = new WeakMap<Typegram.Update, Promise<void>>();
  private readonly activeUpdates = new Set<Promise<void>>();
  private state: 'idle' | 'updates' | 'poll' | 'closed' = 'idle';

  constructor(
    readonly prisma: PrismaClient,
    private readonly scheduledMessages: ScheduledMessageRepository,
    private readonly background: BackgroundTasks,
    private readonly botManager: BotManager,
    private readonly config: Config,
    private readonly messageStorage: MessageStorageService,
    private readonly oldMessageReplyService: OldMessageReplyService,
    private readonly messageService: TelegramMessageService,
    private readonly replyStrategyFinder: ReplyStrategyFinder,
    private readonly scheduledMessageService: ScheduledMessageService,
    private readonly telegramPollingHealthService: TelegramPollingHealthService,
    private readonly telegramPollingSupervisor: TelegramPollingSupervisor,
  ) {}

  async checkStartup(): Promise<void> {
    await this.scheduledMessages.retrieveAll();
  }

  async start({ ingress }: { ingress: 'poll' | 'updates' }): Promise<void> {
    assert(this.state === 'idle', 'Application already started or closed');
    this.state = ingress;
    const primaryTelegraf = this.botManager.getPrimaryBot();
    primaryTelegraf.on(messageFilter(), (context) => {
      // Polling must accept the next update while a previous reply is in flight.
      const task = this.handleMessage(context.message);
      if (ingress === 'updates') this.handling.set(context.update, task);
      task.catch(ErrorService.log);
    });
    primaryTelegraf.catch((error, context) => {
      this.handleTelegrafError(error, context);
      if (ingress === 'updates') throw error;
    });

    if (ingress === 'poll') {
      this.startPolling();
    } else {
      this.background.captureFailures();
    }
    this.messageStorage.startDailyDeletion(this.oldMessageReplyService);
    this.background.run(this.scheduledMessageService.schedule());
    if (ingress === 'updates') await this.drain();
  }

  async handleUpdate(update: Typegram.Update): Promise<void> {
    assert(this.state === 'updates', 'Application is not accepting updates');
    const processing = this.botManager
      .getPrimaryBot()
      .handleUpdate(update)
      .then(() => this.handling.get(update));
    this.activeUpdates.add(processing);
    try {
      await processing;
    } finally {
      this.activeUpdates.delete(processing);
      this.handling.delete(update);
    }
  }

  drain(): Promise<void> {
    return this.background.drain();
  }

  async close(): Promise<void> {
    assert(this.state !== 'poll', 'The production process owns the polling lifecycle');
    this.state = 'closed';
    await Promise.allSettled(this.activeUpdates);
    try {
      await this.drain();
    } finally {
      this.background.cancelTimers();
      await this.prisma.$disconnect();
    }
  }

  private startPolling(): void {
    const primaryTelegraf = this.botManager.getPrimaryBot();
    this.telegramPollingSupervisor.start(
      (onLaunch) => primaryTelegraf.launch(onLaunch),
      () => {
        void (async () => {
          try {
            const me = await primaryTelegraf.telegram.getMe();
            assert(me.username === this.config.primaryBot.username);
            this.telegramPollingHealthService.start(primaryTelegraf.telegram);
          } catch (error) {
            ErrorService.log(error);
          }
        })();
      },
    );
  }

  /**
   * Handles new messages and replies if necessary.
   *
   * @param telegramMessage - The message to reply to
   */
  private async handleMessage(telegramMessage: Typegram.Message): Promise<void> {
    if (!this.messageService.isSupported(telegramMessage)) {
      return;
    }
    const storedMessage = await this.messageService.store(telegramMessage);
    const replyStrategy = this.replyStrategyFinder.getHandlingStrategy(storedMessage);
    return replyStrategy.handle(storedMessage);
  }

  private handleTelegrafError(error: unknown, context: Context): void {
    const update = context.update;
    console.error('Telegram update processing failed.', {
      chatId: this.getUpdateChatId(update)?.toString(),
      updateId: update.update_id,
      updateType: this.getUpdateType(update),
    });
    ErrorService.log(error);
  }

  private getUpdateType(update: Typegram.Update): string {
    return Object.keys(update).find((key) => key !== 'update_id') ?? 'unknown';
  }

  private getUpdateChatId(update: Typegram.Update): number | undefined {
    if ('message' in update) {
      return update.message.chat.id;
    }
    if ('edited_message' in update) {
      return update.edited_message.chat.id;
    }
    if ('channel_post' in update) {
      return update.channel_post.chat.id;
    }
    if ('edited_channel_post' in update) {
      return update.edited_channel_post.chat.id;
    }
    if ('callback_query' in update) {
      return update.callback_query.message?.chat.id;
    }

    return undefined;
  }
}
