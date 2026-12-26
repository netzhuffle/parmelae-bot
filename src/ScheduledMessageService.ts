import { injectable } from 'inversify';

import { BackgroundTasks } from './BackgroundTasks.js';
import type { ScheduledMessageModel } from './generated/prisma/models/ScheduledMessage.js';
import { ScheduledMessageRepository } from './Repositories/ScheduledMessageRepository.js';
import { TelegramService } from './TelegramService.js';

@injectable()
export class ScheduledMessageService {
  constructor(
    private readonly repository: ScheduledMessageRepository,
    private readonly telegram: TelegramService,
    private readonly background: BackgroundTasks,
  ) {}

  /** Restores reminders from the database. */
  async schedule(): Promise<void> {
    const messages = await this.repository.retrieveAll();
    for (const message of messages) {
      const timeout = message.sendAt.getTime() - Date.now();
      if (timeout <= 0) {
        this.send(message.text, message.id, message.chatId);
      } else {
        this.scheduleDelivery(message, timeout);
      }
    }
  }

  scheduleDelivery({ text, id, chatId }: ScheduledMessageModel, delay: number): void {
    this.background.schedule(() => this.send(text, id, chatId), delay);
  }

  send(message: string, id: number, chatId: bigint): void {
    this.background.run(this.telegram.send(message, chatId).then(() => this.repository.delete(id)));
  }
}
