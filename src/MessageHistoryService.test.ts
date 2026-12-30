import { describe, beforeEach, it, expect } from 'bun:test';

import { MessageRepositoryFake } from './Fakes/MessageRepositoryFake.js';
import { MessageHistoryService } from './MessageHistoryService.js';

describe('MessageHistoryService', () => {
  let service: MessageHistoryService;
  let repository: MessageRepositoryFake;

  beforeEach(() => {
    repository = new MessageRepositoryFake();
    service = new MessageHistoryService(repository);
  });

  describe('getHistory', () => {
    it('should return single message when count is 1', async () => {
      const message = repository.addMessage({
        id: 1,
        text: 'Single message',
        toolMessages: [],
      });

      const result = await service.getHistory(1, 1);

      expect(result).toHaveLength(1);
      expect(result[0]).toEqual(message);
      expect(repository.getCallArgs).toEqual([1]);
    });

    it('should include tool call messages in returned messages', async () => {
      repository.addMessage({
        id: 1,
        text: 'Message with tool calls',
        toolCalls: [{ id: 'call-123', name: 'test_tool' }],
        toolMessages: [
          {
            id: 1,
            messageId: 1,
            toolCallId: 'call-123',
            text: 'Tool response',
          },
        ],
      });

      const result = await service.getHistory(1, 1);

      expect(result.map((row) => row.toolCalls)).toEqual([[{ id: 'call-123', name: 'test_tool' }]]);
    });

    it('should follow reply chain when message is a reply', async () => {
      const chatId = BigInt(100);
      const originalMessage = repository.addMessage({
        id: 1,
        chatId,
        text: 'Original message',
        toolMessages: [],
      });
      repository.addMessage({
        id: 2,
        chatId,
        text: 'Reply message',
        replyToMessage: originalMessage,
        replyToMessageId: 1,
        toolMessages: [],
      });

      const result = await service.getHistory(2, 2);

      expect(result.map((row) => row.text)).toEqual(['Original message', 'Reply message']);
      expect(repository.getCallArgs).toEqual([2, 1]);
    });

    it('should fall back to chat history when not a reply', async () => {
      const chatId = BigInt(100);
      repository.addMessage({
        id: 1,
        chatId,
        text: 'First message',
        toolMessages: [],
      });
      repository.addMessage({
        id: 2,
        chatId,
        text: 'Second message',
        toolMessages: [],
      });

      const result = await service.getHistory(2, 2);

      expect(result.map((row) => row.text)).toEqual(['First message', 'Second message']);
      expect(repository.getCallArgs).toEqual([2]);
      expect(repository.getPreviousChatMessageCallArgs).toEqual([{ chatId, beforeMessageId: 2 }]);
    });

    it('should stop when requested count is reached', async () => {
      const chatId = BigInt(100);
      repository.addMessage({
        id: 1,
        chatId,
        text: 'Message 1',
        toolMessages: [],
      });
      repository.addMessage({
        id: 2,
        chatId,
        text: 'Message 2',
        toolMessages: [],
      });
      repository.addMessage({
        id: 3,
        chatId,
        text: 'Message 3',
        toolMessages: [],
      });

      const result = await service.getHistory(3, 2);

      expect(result.map((row) => row.text)).toEqual(['Message 2', 'Message 3']);
    });

    it('should stop when no more messages available', async () => {
      const chatId = BigInt(100);
      const singleMessage = repository.addMessage({
        id: 1,
        chatId,
        text: 'Only message',
        toolMessages: [],
      });

      const result = await service.getHistory(1, 5);

      expect(result).toHaveLength(1);
      expect(result[0]).toEqual(singleMessage);
    });

    it('should handle complex reply chain with tool messages', async () => {
      const chatId = BigInt(100);

      const message1 = repository.addMessage({
        id: 1,
        chatId,
        text: 'Original with tools',
        toolCalls: [{ id: 'call-123', name: 'search_tool' }],
        toolMessages: [
          {
            id: 1,
            messageId: 1,
            toolCallId: 'call-123',
            text: 'Search result',
          },
        ],
      });

      const message2 = repository.addMessage({
        id: 2,
        chatId,
        text: 'Reply to original',
        replyToMessage: message1,
        replyToMessageId: 1,
        toolMessages: [],
      });

      repository.addMessage({
        id: 3,
        chatId,
        text: 'Reply with tools',
        replyToMessage: message2,
        replyToMessageId: 2,
        toolCalls: [{ id: 'call-456', name: 'calc_tool' }],
        toolMessages: [
          {
            id: 2,
            messageId: 3,
            toolCallId: 'call-456',
            text: 'Calculation result',
          },
        ],
      });

      const result = await service.getHistory(3, 3);

      expect(result.map((row) => row.text)).toEqual([
        'Original with tools',
        'Reply to original',
        'Reply with tools',
      ]);
      expect(result.map((row) => row.toolMessages.length)).toEqual([1, 0, 1]);
    });

    it('should include multiple tool call messages', async () => {
      const chatId = BigInt(100);

      const originalMessage = repository.addMessage({
        id: 9,
        chatId,
        text: 'User question',
        toolMessages: [],
      });

      const toolCallMessage1 = repository.addMessage({
        id: 10,
        chatId,
        text: 'Calling search tool...',
        toolMessages: [],
        from: {
          id: BigInt(999),
          isBot: true,
          firstName: 'Bot',
          lastName: null,
          username: 'testbot',
          languageCode: 'en',
        },
      });

      const toolCallMessage2 = repository.addMessage({
        id: 11,
        chatId,
        text: 'Calling calculation tool...',
        toolMessages: [],
        from: {
          id: BigInt(999),
          isBot: true,
          firstName: 'Bot',
          lastName: null,
          username: 'testbot',
          languageCode: 'en',
        },
      });

      repository.addMessage({
        id: 12,
        chatId,
        text: 'Based on the search and calculation, here is the answer.',
        replyToMessage: originalMessage,
        replyToMessageId: 9,
        toolMessages: [],
        toolCallMessages: [toolCallMessage1, toolCallMessage2],
      });

      const result = await service.getHistory(12, 4);

      expect(result).toMatchObject([
        { id: 9, text: 'User question' },
        { id: 10, text: 'Calling search tool...' },
        { id: 11, text: 'Calling calculation tool...' },
        { id: 12, text: 'Based on the search and calculation, here is the answer.' },
      ]);
    });

    it('should include multiple tool call messages in reply chain', async () => {
      const chatId = BigInt(100);

      const originalMessage = repository.addMessage({
        id: 9,
        chatId,
        text: 'User question',
        toolMessages: [],
      });

      const toolCallMessage1 = repository.addMessage({
        id: 10,
        chatId,
        text: 'Calling search tool...',
        toolMessages: [],
        from: {
          id: BigInt(999),
          isBot: true,
          firstName: 'Bot',
          lastName: null,
          username: 'testbot',
          languageCode: 'en',
        },
      });

      const toolCallMessage2 = repository.addMessage({
        id: 11,
        chatId,
        text: 'Calling calculation tool...',
        toolMessages: [],
        from: {
          id: BigInt(999),
          isBot: true,
          firstName: 'Bot',
          lastName: null,
          username: 'testbot',
          languageCode: 'en',
        },
      });

      const finalResponseMessage = repository.addMessage({
        id: 12,
        chatId,
        text: 'Based on the search and calculation, here is the answer.',
        replyToMessage: originalMessage,
        replyToMessageId: 9,
        toolMessages: [],
        toolCallMessages: [toolCallMessage1, toolCallMessage2],
      });

      repository.addMessage({
        id: 13,
        chatId,
        text: 'Thanks',
        replyToMessage: finalResponseMessage,
        replyToMessageId: 12,
        toolMessages: [],
      });

      const result = await service.getHistory(13, 2);

      expect(result).toMatchObject([
        { id: 10, text: 'Calling search tool...' },
        { id: 11, text: 'Calling calculation tool...' },
        { id: 12, text: 'Based on the search and calculation, here is the answer.' },
        { id: 13, text: 'Thanks' },
      ]);
    });

    it('should include multiple tool call messages in history chain', async () => {
      const chatId = BigInt(100);

      const originalMessage = repository.addMessage({
        id: 9,
        chatId,
        text: 'User question',
        toolMessages: [],
      });

      const toolCallMessage1 = repository.addMessage({
        id: 10,
        chatId,
        text: 'Calling search tool...',
        toolMessages: [],
        from: {
          id: BigInt(999),
          isBot: true,
          firstName: 'Bot',
          lastName: null,
          username: 'testbot',
          languageCode: 'en',
        },
      });

      const toolCallMessage2 = repository.addMessage({
        id: 11,
        chatId,
        text: 'Calling calculation tool...',
        toolMessages: [],
        from: {
          id: BigInt(999),
          isBot: true,
          firstName: 'Bot',
          lastName: null,
          username: 'testbot',
          languageCode: 'en',
        },
      });

      repository.addMessage({
        id: 12,
        chatId,
        text: 'Based on the search and calculation, here is the answer.',
        replyToMessage: originalMessage,
        replyToMessageId: 9,
        toolMessages: [],
        toolCallMessages: [toolCallMessage1, toolCallMessage2],
      });

      repository.addMessage({
        id: 13,
        chatId,
        text: 'Thanks',
        toolMessages: [],
      });

      const result = await service.getHistory(13, 2);

      expect(result).toMatchObject([
        { id: 10, text: 'Calling search tool...' },
        { id: 11, text: 'Calling calculation tool...' },
        { id: 12, text: 'Based on the search and calculation, here is the answer.' },
        { id: 13, text: 'Thanks' },
      ]);
    });
  });
});
