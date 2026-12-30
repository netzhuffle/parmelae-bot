import { describe, beforeEach, it, afterEach, expect } from 'bun:test';

import { AIMessage, HumanMessage, ToolMessage } from '@langchain/core/messages';

import { ToolCallAnnouncementNodeFactory } from './AgentStateGraph/ToolCallAnnouncementNodeFactory.js';
import { BotIdentityContext } from './BotIdentityContext.js';
import { ConversationService } from './ConversationService.js';
import { MessageRepositoryFake } from './Fakes/MessageRepositoryFake.js';
import { TelegramServiceFake } from './Fakes/TelegramServiceFake.js';
import { MessageHistoryService } from './MessageHistoryService.js';
import { MessageRepository } from './Repositories/MessageRepository.js';
import { renderTelegramMarkdownSource } from './TelegramMarkdownSource.js';

describe('ConversationService Integration', () => {
  let conversationService: ConversationService;
  let messageHistoryService: MessageHistoryService;
  let messageRepository: MessageRepositoryFake;
  let telegramService: TelegramServiceFake;
  let botContext: BotIdentityContext;

  beforeEach(() => {
    messageRepository = new MessageRepositoryFake();
    telegramService = new TelegramServiceFake();
    botContext = { username: 'testbot' };

    messageHistoryService = new MessageHistoryService(
      messageRepository as unknown as MessageRepository,
    );
    conversationService = new ConversationService(messageHistoryService, telegramService);
  });

  afterEach(() => {
    messageRepository.reset();
  });

  describe('getConversation with tool call messages', () => {
    it.each(['raw', 'Telegram'])(
      'restores assistant prose after multiline tool announcements in %s storage',
      async (storage) => {
        const content = 'Okay.\n[intermediate-answer]';
        const toolCalls = [
          { id: '1', name: 'intermediate-answer', args: { input: 'Working' } },
          { id: '2', name: 'schedule-message', args: { input: '60,hello\nworld' } },
        ];
        const announce = new ToolCallAnnouncementNodeFactory().create(async (text) => {
          return messageRepository.addMessage({
            id: 1,
            text: storage === 'Telegram' ? renderTelegramMarkdownSource(text) : text,
            toolCalls,
            from: {
              id: BigInt(789),
              isBot: true,
              firstName: 'Bot',
              lastName: null,
              username: 'testbot',
              languageCode: null,
            },
          }).id;
        });
        await announce({
          messages: [new AIMessage({ content, tool_calls: toolCalls })],
          toolExecution: {},
          toolCallMessageIds: [],
        });

        const conversation = await conversationService.getConversation(1, 1, botContext);
        expect(conversation.messages[0]).toMatchObject({
          content: storage === 'Telegram' ? 'Okay.\n\\[intermediate-answer\\]' : content,
          tool_calls: toolCalls,
        });
      },
    );

    it('should include tool call messages in chronological order in the conversation flow', async () => {
      const chatId = BigInt(100);
      const botUserId = BigInt(999);
      const userUserId = BigInt(123);

      messageRepository.addMessage({
        id: 1,
        chatId,
        fromId: userUserId,
        text: 'What is the weather in London and what time is it?',
        from: {
          id: userUserId,
          isBot: false,
          firstName: 'John',
          lastName: 'Doe',
          username: 'johndoe',
          languageCode: 'en',
        },
        toolMessages: [],
        toolCallMessages: [],
      });

      const toolCallMessage1 = messageRepository.addMessage({
        id: 2,
        chatId,
        fromId: botUserId,
        text: 'Calling weather tool for London...',
        toolCalls: [{ id: 'call-weather-123', name: 'weather', args: { city: 'London' } }],
        from: {
          id: botUserId,
          isBot: true,
          firstName: 'Bot',
          lastName: null,
          username: 'testbot',
          languageCode: null,
        },
        toolMessages: [
          {
            id: 1,
            messageId: 2,
            toolCallId: 'call-weather-123',
            text: 'Weather in London: Sunny, 22°C',
          },
        ],
        toolCallMessages: [],
      });

      const toolCallMessage2 = messageRepository.addMessage({
        id: 3,
        chatId,
        fromId: botUserId,
        text: 'Calling time tool for current time...',
        toolCalls: [{ id: 'call-time-456', name: 'time', args: {} }],
        from: {
          id: botUserId,
          isBot: true,
          firstName: 'Bot',
          lastName: null,
          username: 'testbot',
          languageCode: null,
        },
        toolMessages: [
          {
            id: 2,
            messageId: 3,
            toolCallId: 'call-time-456',
            text: 'Current time: 14:30 UTC',
          },
        ],
        toolCallMessages: [],
      });

      messageRepository.addMessage({
        id: 4,
        chatId,
        fromId: botUserId,
        replyToMessageId: 1,
        text: 'Based on the weather and time information, here is your answer: It is currently sunny and 22°C in London, and the time is 14:30 UTC.',
        from: {
          id: botUserId,
          isBot: true,
          firstName: 'Bot',
          lastName: null,
          username: 'testbot',
          languageCode: null,
        },
        toolCalls: [],
        toolMessages: [],
        toolCallMessages: [toolCallMessage1, toolCallMessage2],
      });

      const conversation = await conversationService.getConversation(4, 10, botContext);

      expect(conversation.messages).toHaveLength(6);

      expect(conversation.messages[0]).toBeInstanceOf(HumanMessage);
      expect(conversation.messages[0].content).toBe(
        'What is the weather in London and what time is it?',
      );

      expect(conversation.messages[1]).toBeInstanceOf(AIMessage);
      expect(conversation.messages[1]).toMatchObject({ tool_calls: [{ id: 'call-weather-123' }] });
      expect(conversation.messages[1].content).toBe('Calling weather tool for London...');

      expect(conversation.messages[2]).toBeInstanceOf(ToolMessage);
      const toolMessage1 = conversation.messages[2] as ToolMessage;
      expect(toolMessage1.tool_call_id).toBe('call-weather-123');
      expect(toolMessage1.content).toBe('Weather in London: Sunny, 22°C');

      expect(conversation.messages[3]).toBeInstanceOf(AIMessage);
      expect(conversation.messages[3]).toMatchObject({ tool_calls: [{ id: 'call-time-456' }] });
      expect(conversation.messages[3].content).toBe('Calling time tool for current time...');

      expect(conversation.messages[4]).toBeInstanceOf(ToolMessage);
      const toolMessage2 = conversation.messages[4] as ToolMessage;
      expect(toolMessage2.tool_call_id).toBe('call-time-456');
      expect(toolMessage2.content).toBe('Current time: 14:30 UTC');

      expect(conversation.messages[5]).toBeInstanceOf(AIMessage);
      const finalAIMessage = conversation.messages[5] as AIMessage;
      expect(finalAIMessage.content).toBe(
        'Based on the weather and time information, here is your answer: It is currently sunny and 22°C in London, and the time is 14:30 UTC.',
      );
      expect(finalAIMessage.tool_calls).toEqual([]);
    });

    it('should handle conversation with single tool call and response', async () => {
      const chatId = BigInt(200);
      const botUserId = BigInt(999);
      const userUserId = BigInt(456);

      messageRepository.addMessage({
        id: 10,
        chatId,
        fromId: userUserId,
        text: 'Search for information about TypeScript',
        from: {
          id: userUserId,
          isBot: false,
          firstName: 'Alice',
          lastName: 'Smith',
          username: 'alice',
          languageCode: 'en',
        },
        toolMessages: [],
        toolCallMessages: [],
      });

      const searchToolCallMessage = messageRepository.addMessage({
        id: 11,
        chatId,
        fromId: botUserId,
        text: 'Searching for TypeScript information...',
        toolCalls: [{ id: 'call-search-789', name: 'search', args: { query: 'TypeScript' } }],
        from: {
          id: botUserId,
          isBot: true,
          firstName: 'Bot',
          lastName: null,
          username: 'testbot',
          languageCode: null,
        },
        toolMessages: [
          {
            id: 10,
            messageId: 11,
            toolCallId: 'call-search-789',
            text: 'TypeScript is a strongly typed programming language that builds on JavaScript.',
          },
        ],
        toolCallMessages: [],
      });

      messageRepository.addMessage({
        id: 12,
        chatId,
        fromId: botUserId,
        replyToMessageId: 10,
        text: 'Here is what I found about TypeScript: TypeScript is a strongly typed programming language that builds on JavaScript.',
        from: {
          id: botUserId,
          isBot: true,
          firstName: 'Bot',
          lastName: null,
          username: 'testbot',
          languageCode: null,
        },
        toolCalls: [],
        toolMessages: [],
        toolCallMessages: [searchToolCallMessage],
      });

      const conversation = await conversationService.getConversation(12, 5, botContext);

      expect(conversation.messages).toHaveLength(4);

      expect(conversation.messages[0]).toBeInstanceOf(HumanMessage);
      expect(conversation.messages[0].content).toBe('Search for information about TypeScript');

      expect(conversation.messages[1]).toBeInstanceOf(AIMessage);
      expect(conversation.messages[1]).toMatchObject({ tool_calls: [{ id: 'call-search-789' }] });
      expect(conversation.messages[1].content).toBe('Searching for TypeScript information...');

      expect(conversation.messages[2]).toBeInstanceOf(ToolMessage);
      const toolMessage = conversation.messages[2] as ToolMessage;
      expect(toolMessage.tool_call_id).toBe('call-search-789');
      expect(toolMessage.content).toBe(
        'TypeScript is a strongly typed programming language that builds on JavaScript.',
      );

      expect(conversation.messages[3]).toBeInstanceOf(AIMessage);
      const aiMessage = conversation.messages[3] as AIMessage;
      expect(aiMessage.content).toBe(
        'Here is what I found about TypeScript: TypeScript is a strongly typed programming language that builds on JavaScript.',
      );
      expect(aiMessage.tool_calls).toEqual([]);
    });

    it('should handle conversation without tool call messages', async () => {
      const chatId = BigInt(300);
      const userUserId = BigInt(789);

      messageRepository.addMessage({
        id: 20,
        chatId,
        fromId: userUserId,
        text: 'Hello, how are you?',
        from: {
          id: userUserId,
          isBot: false,
          firstName: 'Bob',
          lastName: 'Johnson',
          username: 'bob',
          languageCode: 'en',
        },
        toolMessages: [],
        toolCallMessages: [],
      });

      messageRepository.addMessage({
        id: 21,
        chatId,
        fromId: BigInt(999),
        replyToMessageId: 20,
        text: 'Hello! I am doing well, thank you for asking.',
        from: {
          id: BigInt(999),
          isBot: true,
          firstName: 'Bot',
          lastName: null,
          username: 'testbot',
          languageCode: null,
        },
        toolMessages: [],
        toolCallMessages: [],
      });

      const conversation = await conversationService.getConversation(21, 5, botContext);

      expect(conversation.messages).toHaveLength(2);

      expect(conversation.messages[0]).toBeInstanceOf(HumanMessage);
      expect(conversation.messages[0].content).toBe('Hello, how are you?');

      expect(conversation.messages[1]).toBeInstanceOf(AIMessage);
      expect(conversation.messages[1].content).toBe(
        'Hello! I am doing well, thank you for asking.',
      );
    });
  });
});
