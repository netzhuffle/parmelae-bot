import { inject, injectable } from 'inversify';

import { BackgroundTasks } from './BackgroundTasks.js';
import type { OldMessageReplyService } from './OldMessageReplyService.js';
import { MessageRepository } from './Repositories/MessageRepository.js';
import {
  TelegramMessageWithRelations,
  UnstoredMessageWithRelations,
} from './Repositories/Types.js';

const MAIN_CHAT_TIME_STARTING_HOUR = 11;

const MAIN_CHAT_TIME_ENDING_HOUR = 23;

const HOUR_IN_MILLISECONDS = 60 * 60 * 1000;

@injectable()
export class MessageStorageService {
  constructor(
    @inject(MessageRepository) private readonly messageRepository: Pick<
      MessageRepository,
      'store' | 'deleteOld'
    >,
    private readonly background: BackgroundTasks,
  ) {}

  /** Stores a telegram message and its author if message type is supported by storage. */
  store(message: UnstoredMessageWithRelations): Promise<TelegramMessageWithRelations> {
    return this.messageRepository.store(message);
  }

  /**
   * Starts daily message deletion.
   *
   * Waits until random time between main chat time to execute the deletion. Instantly deletes if currently in between
   * main chat time. Schedules daily deletion.
   */
  startDailyDeletion(oldMessageReplyService: Pick<OldMessageReplyService, 'reply'>): void {
    const nowInMilliseconds = Date.now();
    const now = new Date();
    const todaysMainChatStartTimeInMilliseconds = now.setHours(
      MAIN_CHAT_TIME_STARTING_HOUR,
      0,
      0,
      0,
    );
    const todaysMainChatEndTimeInMilliseconds = now.setHours(
      MAIN_CHAT_TIME_ENDING_HOUR,
      59,
      59,
      999,
    );
    if (
      nowInMilliseconds >= todaysMainChatStartTimeInMilliseconds &&
      nowInMilliseconds <= todaysMainChatEndTimeInMilliseconds
    ) {
      this.deleteAndScheduleNext(oldMessageReplyService);
    } else {
      this.scheduleNextDeletion(oldMessageReplyService);
    }
  }

  private deleteAndScheduleNext(oldMessageReplyService: Pick<OldMessageReplyService, 'reply'>) {
    this.background.run(
      this.messageRepository
        .deleteOld()
        .then((deletedMessages) => oldMessageReplyService.reply(deletedMessages)),
      (e) => console.error('old messages could not be deleted or replied to', e),
    );
    this.scheduleNextDeletion(oldMessageReplyService);
  }

  private scheduleNextDeletion(oldMessageReplyService: Pick<OldMessageReplyService, 'reply'>) {
    const mainChatLengthInHours = MAIN_CHAT_TIME_ENDING_HOUR - MAIN_CHAT_TIME_STARTING_HOUR + 1;
    const mainChatLengthInMilliseconds = mainChatLengthInHours * HOUR_IN_MILLISECONDS;
    const randomMillisecondInMainChatTime = Math.floor(
      Math.random() * mainChatLengthInMilliseconds,
    );
    const tomorrowMainChatStartTimeDate = new Date();
    tomorrowMainChatStartTimeDate.setDate(tomorrowMainChatStartTimeDate.getDate() + 1);
    const tomorrowMainChatStartTimeInMilliseconds = tomorrowMainChatStartTimeDate.setHours(
      MAIN_CHAT_TIME_STARTING_HOUR,
      0,
      0,
      0,
    );
    const waitingTimeInMilliseconds =
      tomorrowMainChatStartTimeInMilliseconds + randomMillisecondInMainChatTime - Date.now();
    this.background.schedule(
      this.deleteAndScheduleNext.bind(this, oldMessageReplyService),
      waitingTimeInMilliseconds,
    );
  }
}
