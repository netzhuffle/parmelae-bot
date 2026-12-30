import { beforeEach, afterEach, describe, it, expect, jest } from 'bun:test';

import { BackgroundTasks } from './BackgroundTasks.js';
import { MessageRepositoryFake } from './Fakes/MessageRepositoryFake.js';
import { OldMessageReplyServiceFake } from './Fakes/OldMessageReplyServiceFake.js';
import { MessageStorageService } from './MessageStorageService.js';
import { MessageWithUser } from './Repositories/Types.js';

describe('MessageStorageService', () => {
  let messageStorageService: MessageStorageService;
  let messageRepository: MessageRepositoryFake;
  let oldMessageReplyService: OldMessageReplyServiceFake;

  let background: BackgroundTasks;

  beforeEach(() => {
    background = new BackgroundTasks();
    jest.useFakeTimers();
    messageRepository = new MessageRepositoryFake();
    oldMessageReplyService = new OldMessageReplyServiceFake();
    messageStorageService = new MessageStorageService(messageRepository, background);
  });

  afterEach(() => {
    jest.useRealTimers();
    messageRepository.reset();
    oldMessageReplyService.reset();
  });

  describe('startDailyOldMessageReplies', () => {
    it('should immediately check for old messages and schedule the next check when called during main chat time', async () => {
      const testTime = new Date('2024-01-15T15:00:00Z');
      jest.setSystemTime(testTime);

      const claimedMessages: MessageWithUser[] = [
        {
          id: 1,
          telegramMessageId: 123,
          chatId: BigInt(456),
          fromId: BigInt(789),
          sentAt: new Date('2024-01-08T10:00:00Z'),
          editedAt: null,
          replyToMessageId: null,
          text: 'Old message',
          imageFileId: null,
          stickerFileId: null,
          toolCalls: null,
          messageAfterToolCallsId: null,
          from: {
            id: BigInt(789),
            username: 'testuser',
            firstName: 'Test',
            lastName: null,
            isBot: false,
            languageCode: null,
          },
        },
      ];

      messageRepository.claimOldMessagesForReplyReturnData = claimedMessages;

      messageStorageService.startDailyOldMessageReplies(oldMessageReplyService);

      await background.drain();

      expect(messageRepository.claimOldMessagesForReplyCallArgs.length).toBeGreaterThan(0);
      expect(oldMessageReplyService.replyCallArgs.length).toBeGreaterThan(0);
      expect(oldMessageReplyService.replyCallArgs[0]).toEqual(claimedMessages);
    });

    it('should schedule for next main chat window when called outside main chat time', () => {
      const testTime = new Date('2024-01-15T05:00:00Z');
      jest.setSystemTime(testTime);

      messageStorageService.startDailyOldMessageReplies(oldMessageReplyService);

      expect(messageRepository.claimOldMessagesForReplyCallArgs.length).toBe(0);

      const timerCount = jest.getTimerCount();
      expect(timerCount).toBeGreaterThan(0);
    });
  });

  describe('scheduleNextReplyCheck', () => {
    it('should schedule a timer when called outside main chat time', () => {
      const testTime = new Date('2024-01-15T00:00:00Z');
      jest.setSystemTime(testTime);

      messageStorageService.startDailyOldMessageReplies(oldMessageReplyService);

      const timerCount = jest.getTimerCount();
      expect(timerCount).toBeGreaterThan(0);
    });
  });
});
