import { describe, expect, it, mock, spyOn } from 'bun:test';

import { AIMessage } from '@langchain/core/messages';

import { AgentStateGraphFactory } from './AgentStateGraph/AgentStateGraphFactory.js';
import { getAiMessageTextContent, getLastAiMessageTextContent } from './AiMessageTextContent.js';
import { ChatGptAgentService } from './ChatGptAgentService.js';
import { Conversation } from './Conversation.js';
import { ErrorService } from './ErrorService.js';
import { ConfigFake } from './Fakes/ConfigFake.js';
import { GptModels, GptModelsProvider } from './GptModelsProvider.js';
import { createContainer } from './inversify.config.js';
import { ChatGptRoles } from './MessageGenerators/ChatGptMessage.js';
import type { Identity } from './MessageGenerators/Identities/Identity.js';

describe('getAiMessageTextContent', () => {
  it('returns string content unchanged', () => {
    expect(getAiMessageTextContent(new AIMessage('Hello'))).toBe('Hello');
  });

  it('extracts text from Responses-style content blocks', () => {
    const message = new AIMessage({
      content: [{ type: 'text', text: 'Hello from responses' }],
    });

    expect(getAiMessageTextContent(message)).toBe('Hello from responses');
  });
});

describe('getLastAiMessageTextContent', () => {
  it('extracts text from serialized ai messages in LangGraph state', () => {
    expect(
      getLastAiMessageTextContent([
        { type: 'human', content: 'Question' },
        { type: 'ai', content: [{ type: 'text', text: 'Streamed answer' }] },
      ]),
    ).toBe('Streamed answer');
  });

  it('reads text from fallback blocks and skips malformed blocks', () => {
    expect(
      getLastAiMessageTextContent([
        {
          type: 'ai',
          content: null,
          contentBlocks: [
            { type: 'text', text: 'First' },
            null,
            { type: 'image', text: 'Ignored' },
            { type: 'text', text: 42 },
            { type: 'text', text: 'Last' },
          ],
        },
      ]),
    ).toBe('First\nLast');
  });

  it('finds the last assistant message even when state ends with a non-ai message', () => {
    expect(
      getLastAiMessageTextContent([
        new AIMessage('Earlier answer'),
        { type: 'tool', content: 'tool output' },
      ]),
    ).toBe('Earlier answer');
  });
});

describe('ChatGptAgentService.generate', () => {
  const identity: Identity = {
    name: 'Test',
    systemPrompt: 'Test system prompt',
    conversationLength: 1,
    tools: [],
  };

  for (const [stage, expected] of [
    ['before output', []],
    ['after a tool', ['scheduled']],
    ['after a draft', ['Checking']],
  ] as const) {
    it(`reports a failure ${stage} once without replaying the graph`, async () => {
      const container = createContainer(undefined, new ConfigFake());
      const service = container.get(ChatGptAgentService);
      const factory = container.get(AgentStateGraphFactory);
      const graph = factory.create({
        tools: [],
        llm: container.get(GptModelsProvider).getModel(GptModels.Sol),
        announceToolCall: async () => 1,
      });
      spyOn(factory, 'create').mockReturnValue(graph);
      const failure = new Error('Request rejected');
      const effects: string[] = [];
      const sink = {
        appendText: async (text: string) => {
          effects.push(text);
        },
        reset: mock(async () => {
          if (stage === 'after a draft') throw new Error('Reset failed');
        }),
      };
      const stream = spyOn(graph, 'stream').mockImplementation(async () => {
        if (stage === 'after a tool') effects.push('scheduled');
        if (stage === 'after a draft') await sink.appendText('Checking');
        throw failure;
      });
      const log = spyOn(ErrorService, 'log').mockImplementation(() => undefined);
      try {
        const result = await service.generate(
          { chatId: -42n, fromId: 2n, telegramMessageId: 1 },
          new Conversation([]),
          async () => 1,
          identity,
          sink,
        );
        expect(stream).toHaveBeenCalledTimes(1);
        expect(effects).toEqual([...expected]);
        expect(log.mock.calls).toEqual([[failure]]);
        expect(sink.reset).toHaveBeenCalledTimes(1);
        expect(result).toEqual({
          message: { role: ChatGptRoles.Assistant, content: 'Ich konnte keine Antwort erstellen.' },
          toolCallMessageIds: [],
        });
      } finally {
        log.mockRestore();
      }
    });
  }
});
