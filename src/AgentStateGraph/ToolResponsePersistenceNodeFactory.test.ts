import { describe, beforeEach, it, expect, mock } from 'bun:test';

import { AIMessage, HumanMessage, ToolMessage } from '@langchain/core/messages';

import { MessageRepository } from '../Repositories/MessageRepository.js';
import { StateAnnotation } from './StateAnnotation.js';
import { ToolResponsePersistenceNodeFactory } from './ToolResponsePersistenceNodeFactory.js';

const mockUpdateToolCalls = mock(() => Promise.resolve());

const mockMessageRepository = {
  updateToolCalls: mockUpdateToolCalls,
} as unknown as MessageRepository;

describe('ToolResponsePersistenceNodeFactory', () => {
  let factory: ToolResponsePersistenceNodeFactory;
  let node: (state: typeof StateAnnotation.State) => Promise<object>;

  beforeEach(() => {
    mock.clearAllMocks();
    factory = new ToolResponsePersistenceNodeFactory(mockMessageRepository);
    node = factory.create();
  });

  describe('create', () => {
    it('should persist tool calls and responses when context is available', async () => {
      const originalAIMessage = new AIMessage({
        content: 'Checking weather',
        tool_calls: [
          {
            id: 'call-123',
            name: 'weather',
            args: { location: 'London' },
          },
          {
            id: 'call-124',
            name: 'time',
            args: { timezone: 'UTC' },
          },
        ],
      });

      const toolMessage1 = new ToolMessage({
        content: 'Weather is sunny, 22°C',
        tool_call_id: 'call-123',
      });

      const toolMessage2 = new ToolMessage({
        content: 'Current time is 14:30',
        tool_call_id: 'call-124',
      });

      const state: typeof StateAnnotation.State = {
        messages: [
          new HumanMessage('What is the weather in London?'),
          originalAIMessage,
          toolMessage1,
          toolMessage2,
        ],
        toolExecution: {
          announcementMessageId: 456,
          originalAIMessage,
          currentToolCallIds: ['call-123', 'call-124'],
        },
        toolCallMessageIds: [],
      };

      await node(state);
      expect(mockUpdateToolCalls).toHaveBeenCalledTimes(1);
      expect(mockUpdateToolCalls).toHaveBeenCalledWith(456, originalAIMessage.tool_calls, [
        { toolCallId: 'call-123', text: 'Weather is sunny, 22°C' },
        { toolCallId: 'call-124', text: 'Current time is 14:30' },
      ]);
    });

    it('should only persist tool messages from current execution', async () => {
      const originalAIMessage = new AIMessage({
        content: 'Checking weather',
        tool_calls: [
          {
            id: 'call-123',
            name: 'weather',
            args: { location: 'London' },
          },
        ],
      });

      const currentToolMessage = new ToolMessage({
        content: 'Weather is sunny, 22°C',
        tool_call_id: 'call-123',
      });

      const oldToolMessage = new ToolMessage({
        content: 'Old response',
        tool_call_id: 'call-999',
      });

      const state: typeof StateAnnotation.State = {
        messages: [
          new HumanMessage('What is the weather?'),
          oldToolMessage,
          originalAIMessage,
          currentToolMessage,
        ],
        toolExecution: {
          announcementMessageId: 456,
          originalAIMessage,
          currentToolCallIds: ['call-123'],
        },
        toolCallMessageIds: [],
      };

      await node(state);
      expect(mockUpdateToolCalls).toHaveBeenCalledTimes(1);
      expect(mockUpdateToolCalls).toHaveBeenCalledWith(456, originalAIMessage.tool_calls, [
        { toolCallId: 'call-123', text: 'Weather is sunny, 22°C' },
      ]);
    });

    it('should only persist tool calls that have responses', async () => {
      const originalAIMessage = new AIMessage({
        content: 'Checking weather and time',
        tool_calls: [
          {
            id: 'call-123',
            name: 'weather',
            args: { location: 'London' },
          },
          {
            id: 'call-124',
            name: 'time',
            args: { timezone: 'UTC' },
          },
        ],
      });

      const toolMessage1 = new ToolMessage({
        content: 'Weather is sunny, 22°C',
        tool_call_id: 'call-123',
      });

      const state: typeof StateAnnotation.State = {
        messages: [
          new HumanMessage('What is the weather and time?'),
          originalAIMessage,
          toolMessage1,
        ],
        toolExecution: {
          announcementMessageId: 456,
          originalAIMessage,
          currentToolCallIds: ['call-123', 'call-124'],
        },
        toolCallMessageIds: [],
      };

      await node(state);
      expect(mockUpdateToolCalls).toHaveBeenCalledTimes(1);
      expect(mockUpdateToolCalls).toHaveBeenCalledWith(
        456,
        [originalAIMessage.tool_calls![0]],
        [{ toolCallId: 'call-123', text: 'Weather is sunny, 22°C' }],
      );
    });

    it('should skip persistence when no tool execution context', async () => {
      const state: typeof StateAnnotation.State = {
        messages: [new HumanMessage('Hello'), new AIMessage('Hi there')],
        toolExecution: {},
        toolCallMessageIds: [],
      };

      const result = await node(state);

      expect(mockUpdateToolCalls).not.toHaveBeenCalled();

      expect(result).toEqual({});
    });

    it('should skip persistence when missing announcement message ID', async () => {
      const originalAIMessage = new AIMessage({
        content: 'Checking weather',
        tool_calls: [{ id: 'call-123', name: 'weather', args: {} }],
      });

      const state: typeof StateAnnotation.State = {
        messages: [originalAIMessage],
        toolExecution: {
          originalAIMessage,
          currentToolCallIds: ['call-123'],
        },
        toolCallMessageIds: [],
      };

      const result = await node(state);

      expect(mockUpdateToolCalls).not.toHaveBeenCalled();

      expect(result).toEqual({});
    });

    it('should skip persistence when missing current tool call IDs', async () => {
      const originalAIMessage = new AIMessage({
        content: 'Checking weather',
        tool_calls: [{ id: 'call-123', name: 'weather', args: {} }],
      });

      const state: typeof StateAnnotation.State = {
        messages: [originalAIMessage],
        toolExecution: {
          announcementMessageId: 456,
          originalAIMessage,
        },
        toolCallMessageIds: [],
      };

      const result = await node(state);

      expect(mockUpdateToolCalls).not.toHaveBeenCalled();

      expect(result).toEqual({});
    });

    it('should handle database errors gracefully', async () => {
      const originalAIMessage = new AIMessage({
        content: 'Checking weather',
        tool_calls: [{ id: 'call-123', name: 'weather', args: {} }],
      });

      const toolMessage = new ToolMessage({
        content: 'Weather response',
        tool_call_id: 'call-123',
      });

      const state: typeof StateAnnotation.State = {
        messages: [originalAIMessage, toolMessage],
        toolExecution: {
          announcementMessageId: 456,
          originalAIMessage,
          currentToolCallIds: ['call-123'],
        },
        toolCallMessageIds: [],
      };

      mockUpdateToolCalls.mockImplementation(() => Promise.reject(new Error('Database error')));

      try {
        await node(state);
        expect.unreachable('Expected promise to reject');
      } catch (error) {
        expect(error).toBeInstanceOf(Error);
        expect((error as Error).message).toContain('Database error');
      }
    });
  });
});
