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

const DAY_IN_MILLISECONDS = 24 * HOUR_IN_MILLISECONDS;

const SEVEN_DAYS_IN_MILLISECONDS = 7 * DAY_IN_MILLISECONDS;

@injectable()
export class MessageStorageService {
  constructor(
    @inject(MessageRepository) private readonly messageRepository: Pick<
      MessageRepository,
      'store' | 'claimOldMessagesForReply'
    >,
    private readonly background: BackgroundTasks,
  ) {}

  /** Stores a telegram message and its author if message type is supported by storage. */
  store(message: UnstoredMessageWithRelations): Promise<TelegramMessageWithRelations> {
    return this.messageRepository.store(message);
  }

  /** Check immediately during main chat hours and at a random time each following day. */
  startDailyOldMessageReplies(oldMessageReplyService: Pick<OldMessageReplyService, 'reply'>): void {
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
      this.replyAndScheduleNext(oldMessageReplyService);
    } else {
      this.scheduleNextReplyCheck(oldMessageReplyService);
    }
  }

  private replyAndScheduleNext(oldMessageReplyService: Pick<OldMessageReplyService, 'reply'>) {
    const cutoff = new Date(Date.now() - SEVEN_DAYS_IN_MILLISECONDS);
    const initialStart = new Date(cutoff.getTime() - DAY_IN_MILLISECONDS);
    this.background.run(
      this.messageRepository
        .claimOldMessagesForReply({ initialStart, cutoff })
        .then((claimedMessages) => oldMessageReplyService.reply(claimedMessages)),
      (e) => console.error('failed to process old message replies', e),
    );
    this.scheduleNextReplyCheck(oldMessageReplyService);
  }

  private scheduleNextReplyCheck(oldMessageReplyService: Pick<OldMessageReplyService, 'reply'>) {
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
      this.replyAndScheduleNext.bind(this, oldMessageReplyService),
      waitingTimeInMilliseconds,
    );
  }
}
