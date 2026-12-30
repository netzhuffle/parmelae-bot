import { describe, it, expect, mock, spyOn } from 'bun:test';

import { StructuredTool } from '@langchain/core/tools';
import { ChatOpenAI } from '@langchain/openai';

import { AgentStateGraphFactory } from './AgentStateGraphFactory.js';
import { ModelNodeFactory } from './ModelNodeFactory.js';
import { ToolCallAnnouncementNodeFactory } from './ToolCallAnnouncementNodeFactory.js';
import { ToolResponsePersistenceNodeFactory } from './ToolResponsePersistenceNodeFactory.js';
import { ToolsNodeFactory } from './ToolsNodeFactory.js';

describe('AgentStateGraphFactory', () => {
  it('should create factory with dependencies', () => {
    const factory = new AgentStateGraphFactory(
      new ModelNodeFactory(),
      new ToolsNodeFactory(),
      new ToolCallAnnouncementNodeFactory(),
      new ToolResponsePersistenceNodeFactory({ updateToolCalls: async () => undefined }),
    );

    expect(factory).toBeDefined();
    expect(factory).toBeInstanceOf(AgentStateGraphFactory);
  });

  it('should call factory create methods when building graph', () => {
    const mockLlm = new ChatOpenAI({ apiKey: 'fake-key' });
    const mockBoundLlm = mockLlm.bindTools([]);
    const mockBindTools = spyOn(mockLlm, 'bindTools').mockReturnValue(mockBoundLlm);
    const tools: StructuredTool[] = [];
    const announceToolCall = mock(() => Promise.resolve(123));

    const agentNodeFactory = new ModelNodeFactory();
    const toolsNodeFactory = new ToolsNodeFactory();
    const toolCallAnnouncementNodeFactory = new ToolCallAnnouncementNodeFactory();
    const toolResponsePersistenceNodeFactory = new ToolResponsePersistenceNodeFactory({
      updateToolCalls: async () => undefined,
    });

    const mockAgentNodeFactoryCreate = spyOn(agentNodeFactory, 'create');
    const mockToolsNodeFactoryCreate = spyOn(toolsNodeFactory, 'create');
    const mockToolCallAnnouncementNodeFactoryCreate = spyOn(
      toolCallAnnouncementNodeFactory,
      'create',
    );
    const mockToolResponsePersistenceNodeFactoryCreate = spyOn(
      toolResponsePersistenceNodeFactory,
      'create',
    );

    const factory = new AgentStateGraphFactory(
      agentNodeFactory,
      toolsNodeFactory,
      toolCallAnnouncementNodeFactory,
      toolResponsePersistenceNodeFactory,
    );

    factory.create({ tools, llm: mockLlm, announceToolCall });

    expect(mockBindTools).toHaveBeenCalledWith(tools);
    expect(mockAgentNodeFactoryCreate).toHaveBeenCalledWith(mockBoundLlm);
    expect(mockToolsNodeFactoryCreate).toHaveBeenCalledWith(tools);
    expect(mockToolCallAnnouncementNodeFactoryCreate).toHaveBeenCalledWith(
      announceToolCall,
      undefined,
    );
    expect(mockToolResponsePersistenceNodeFactoryCreate).toHaveBeenCalled();
  });
});
