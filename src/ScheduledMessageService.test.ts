import { beforeEach, afterEach, describe, it, expect, jest } from 'bun:test';

import { BackgroundTasks } from './BackgroundTasks.js';
import { ScheduledMessageRepositoryFake } from './Fakes/ScheduledMessageRepositoryFake.js';
import { TelegramServiceFake } from './Fakes/TelegramServiceFake.js';
import { ScheduledMessageModel } from './generated/prisma/models/ScheduledMessage.js';
import type { ScheduledMessageRepository } from './Repositories/ScheduledMessageRepository.js';
import { ScheduledMessageService } from './ScheduledMessageService.js';

describe('ScheduledMessageService', () => {
  let scheduledMessageService: ScheduledMessageService;
  let repository: ScheduledMessageRepositoryFake;
  let telegram: TelegramServiceFake;

  let background: BackgroundTasks;

  beforeEach(() => {
    background = new BackgroundTasks();
    jest.useFakeTimers();
    repository = new ScheduledMessageRepositoryFake();
    telegram = new TelegramServiceFake();
    scheduledMessageService = new ScheduledMessageService(
      repository as unknown as ScheduledMessageRepository,
      telegram,
      background,
    );
  });

  afterEach(() => {
    jest.useRealTimers();
    repository.reset();
    telegram.reset();
  });

  describe('schedule', () => {
    it('should send messages immediately if sendAt is in the past', async () => {
      const now = new Date('2024-01-15T12:00:00Z');
      jest.setSystemTime(now);

      const pastMessage: ScheduledMessageModel = {
        id: 1,
        chatId: BigInt(456),
        fromId: BigInt(789),
        sendAt: new Date('2024-01-15T11:00:00Z'),
        scheduledAt: new Date('2024-01-15T10:00:00Z'),
        text: 'Past message',
      };

      repository.addScheduledMessage(pastMessage);
      telegram.sendReturnData = [123];

      await scheduledMessageService.schedule();

      expect(telegram.sendCallArgs.length).toBeGreaterThan(0);
      expect(telegram.sendCallArgs[0]?.message).toBe('Past message');
      expect(telegram.sendCallArgs[0]?.chatId).toBe(BigInt(456));
    });

    it('keeps a restored reminder pending until the last millisecond elapses', async () => {
      const now = new Date('2024-01-15T12:00:00Z');
      jest.setSystemTime(now);

      const soonMessage: ScheduledMessageModel = {
        id: 2,
        chatId: BigInt(456),
        fromId: BigInt(789),
        sendAt: new Date('2024-01-15T12:00:00.500Z'),
        scheduledAt: new Date('2024-01-15T10:00:00Z'),
        text: 'Soon message',
      };

      repository.addScheduledMessage(soonMessage);
      telegram.sendReturnData = [123];

      await scheduledMessageService.schedule();

      jest.advanceTimersByTime(499);
      await background.drain();
      expect(telegram.sendCallArgs).toHaveLength(0);
      expect(await repository.retrieveAll()).toEqual([soonMessage]);

      jest.advanceTimersByTime(1);
      await background.drain();
      expect(telegram.sendCallArgs).toMatchObject([{ message: 'Soon message' }]);
      expect(await repository.retrieveAll()).toEqual([]);
    });

    it('should schedule messages with setTimeout if sendAt is in the future', async () => {
      const now = new Date('2024-01-15T12:00:00Z');
      jest.setSystemTime(now);

      const futureMessage: ScheduledMessageModel = {
        id: 3,
        chatId: BigInt(456),
        fromId: BigInt(789),
        sendAt: new Date('2024-01-15T12:05:00Z'),
        scheduledAt: new Date('2024-01-15T10:00:00Z'),
        text: 'Future message',
      };

      repository.addScheduledMessage(futureMessage);
      telegram.sendReturnData = [123];

      await scheduledMessageService.schedule();

      expect(telegram.sendCallArgs.length).toBe(0);

      const timerCount = jest.getTimerCount();
      expect(timerCount).toBeGreaterThan(0);

      jest.advanceTimersByTime(5 * 60 * 1000);

      jest.runAllTimers();
      await Promise.resolve();

      expect(telegram.sendCallArgs.length).toBeGreaterThan(0);
      expect(telegram.sendCallArgs[0]?.message).toBe('Future message');
      expect(telegram.sendCallArgs[0]?.chatId).toBe(BigInt(456));
    });

    it('should handle multiple messages with different send times', async () => {
      const now = new Date('2024-01-15T12:00:00Z');
      jest.setSystemTime(now);

      const messages: ScheduledMessageModel[] = [
        {
          id: 1,
          chatId: BigInt(456),
          fromId: BigInt(789),
          sendAt: new Date('2024-01-15T11:00:00Z'),
          scheduledAt: new Date('2024-01-15T10:00:00Z'),
          text: 'Past message',
        },
        {
          id: 2,
          chatId: BigInt(456),
          fromId: BigInt(789),
          sendAt: new Date('2024-01-15T12:02:00Z'),
          scheduledAt: new Date('2024-01-15T10:00:00Z'),
          text: 'Future message',
        },
      ];

      messages.forEach((msg) => repository.addScheduledMessage(msg));
      telegram.sendReturnData = [123, 124];

      await scheduledMessageService.schedule();

      expect(telegram.sendCallArgs.length).toBeGreaterThan(0);
      expect(telegram.sendCallArgs[0]?.message).toBe('Past message');

      const timerCount = jest.getTimerCount();
      expect(timerCount).toBeGreaterThan(0);

      jest.advanceTimersByTime(2 * 60 * 1000);
      jest.runAllTimers();
      await Promise.resolve();

      expect(telegram.sendCallArgs.length).toBeGreaterThanOrEqual(2);
    });
  });

  describe('send', () => {
    it('should send message via telegram and delete from repository on success', async () => {
      const chatId = BigInt(456);
      const messageId = 123;
      const messageText = 'Test message';

      repository.addScheduledMessage({
        id: messageId,
        chatId,
        fromId: BigInt(789),
        sendAt: new Date(),
        scheduledAt: new Date(),
        text: messageText,
      });

      telegram.sendReturnData = [456];

      scheduledMessageService.send(messageText, messageId, chatId);

      jest.runAllTimers();
      await background.drain();

      expect(telegram.sendCallArgs.length).toBeGreaterThan(0);
      expect(telegram.sendCallArgs[0]?.message).toBe(messageText);
      expect(telegram.sendCallArgs[0]?.chatId).toBe(chatId);
      expect(repository.deleteCallArgs).toContain(messageId);
    });

    it('should not delete message from repository on send error', async () => {
      const chatId = BigInt(456);
      const messageId = 123;
      const messageText = 'Test message';

      telegram.sendShouldThrow = true;
      telegram.sendError = new Error('Send failed');
      background.captureFailures();

      scheduledMessageService.send(messageText, messageId, chatId);

      await expect(background.drain()).rejects.toBeInstanceOf(AggregateError);
      await background.drain();

      expect(telegram.sendCallArgs.length).toBeGreaterThan(0);
      expect(repository.deleteCallArgs).not.toContain(messageId);
    });
  });
});
