import { beforeEach, afterEach, describe, it, expect, jest } from 'bun:test';

import { BackgroundTasks } from '../BackgroundTasks.js';
import { ScheduledMessageRepositoryFake } from '../Fakes/ScheduledMessageRepositoryFake.js';
import { TelegramServiceFake } from '../Fakes/TelegramServiceFake.js';
import type { ScheduledMessageRepository } from '../Repositories/ScheduledMessageRepository.js';
import { ScheduledMessageService } from '../ScheduledMessageService.js';
import { ScheduleMessageTool } from './ScheduleMessageTool.js';

describe('ScheduleMessageTool', () => {
  let scheduleMessageTool: ScheduleMessageTool;
  let repository: ScheduledMessageRepositoryFake;
  let telegram: TelegramServiceFake;
  let background: BackgroundTasks;
  const chatId = BigInt(456);
  const fromId = BigInt(789);

  beforeEach(() => {
    jest.useFakeTimers();
    repository = new ScheduledMessageRepositoryFake();
    telegram = new TelegramServiceFake();
    background = new BackgroundTasks();
    const scheduledMessageRepository = repository as unknown as ScheduledMessageRepository;
    const service = new ScheduledMessageService(scheduledMessageRepository, telegram, background);
    scheduleMessageTool = new ScheduleMessageTool(
      scheduledMessageRepository,
      service,
      chatId,
      fromId,
    );
  });

  afterEach(() => {
    jest.useRealTimers();
    repository.reset();
  });

  describe('_call', () => {
    it('should schedule message with valid input', async () => {
      const now = new Date('2024-01-15T12:00:00Z');
      jest.setSystemTime(now);

      const seconds = 60;
      const messageText = 'Test reminder';
      const input = `${seconds},${messageText}`;

      const result: string = await scheduleMessageTool.invoke(input);

      expect(repository.createCallArgs.length).toBeGreaterThan(0);
      const createCall = repository.createCallArgs[0];
      if (createCall) {
        expect(createCall.text).toBe(messageText);
        expect(createCall.chatId).toBe(chatId);
        expect(createCall.fromId).toBe(fromId);
      }

      const timerCount = jest.getTimerCount();
      expect(timerCount).toBeGreaterThan(0);

      expect(result).toContain('Successfully scheduled message for');
      expect(result).toContain('CET');
    });

    it('should return error for input without comma', async () => {
      const input = '60Test reminder';

      const result: string = await scheduleMessageTool.invoke(input);

      expect(result).toBe(
        'Error: Invalid input. Input should be a comma separated list of "integer amount of seconds in the future","message text".',
      );
      expect(repository.createCallArgs.length).toBe(0);
    });

    it('should return error for non-numeric first argument', async () => {
      const input = 'not-a-number,Test reminder';

      const result: string = await scheduleMessageTool.invoke(input);

      expect(result).toBe(
        'Error: Invalid input. Input should be a comma separated list of "integer amount of seconds in the future","message text". First value must be a positive integer. Use the "date-time" tool if you need to get the current time for calculation purposes.',
      );
      expect(repository.createCallArgs.length).toBe(0);
    });

    it('should return error for negative number', async () => {
      const input = '-60,Test reminder';

      const result: string = await scheduleMessageTool.invoke(input);

      expect(result).toBe(
        'Error: Invalid input. Input should be a comma separated list of "integer amount of seconds in the future","message text". First value must be a positive integer. Use the "date-time" tool if you need to get the current time for calculation purposes.',
      );
      expect(repository.createCallArgs.length).toBe(0);
    });

    it('sends at the requested deadline and deletes the delivered reminder', async () => {
      telegram.sendReturnData = [1];
      await scheduleMessageTool.invoke('120,Test message');
      jest.advanceTimersByTime(119999);
      await background.drain();
      expect(telegram.sendCallArgs).toEqual([]);
      expect(await repository.retrieveAll()).toHaveLength(1);
      jest.advanceTimersByTime(1);
      await background.drain();
      expect(telegram.sendCallArgs).toEqual([{ message: 'Test message', chatId }]);
      expect(await repository.retrieveAll()).toEqual([]);
    });

    it('should return error message when repository.create fails', async () => {
      const now = new Date('2024-01-15T12:00:00Z');
      jest.setSystemTime(now);

      const seconds = 60;
      const messageText = 'Test message';
      const input = `${seconds},${messageText}`;

      repository.createShouldThrow = true;
      repository.createError = new Error('Database error');

      const result: string = await scheduleMessageTool.invoke(input);

      expect(result).toBe('Error: Failed scheduling the message.');
      expect(repository.createCallArgs.length).toBeGreaterThan(0);

      repository.createShouldThrow = false;
      expect(await scheduleMessageTool.invoke(input)).toContain('Successfully scheduled');
      expect(await repository.retrieveAll()).toHaveLength(1);
    });

    it('should trim message text', async () => {
      const now = new Date('2024-01-15T12:00:00Z');
      jest.setSystemTime(now);

      const seconds = 60;
      const messageText = '  Test message with spaces  ';
      const input = `${seconds},${messageText}`;

      await scheduleMessageTool.invoke(input);

      expect(repository.createCallArgs.length).toBeGreaterThan(0);
      const createCall = repository.createCallArgs[0];
      if (createCall) {
        expect(createCall.text).toBe('Test message with spaces');
      }
    });
  });
});
