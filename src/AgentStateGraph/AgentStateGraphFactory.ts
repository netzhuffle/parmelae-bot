import { AIMessage } from '@langchain/core/messages';
import { StructuredTool, Tool } from '@langchain/core/tools';
import { END, START, StateGraph } from '@langchain/langgraph';
import { ChatOpenAI } from '@langchain/openai';
import { injectable } from 'inversify';

import type { AnnounceToolCall } from '../ToolCallAnnouncement.js';
import { ModelNodeFactory } from './ModelNodeFactory.js';
import { StateAnnotation } from './StateAnnotation.js';
import { ToolCallAnnouncementNodeFactory } from './ToolCallAnnouncementNodeFactory.js';
import { ToolResponsePersistenceNodeFactory } from './ToolResponsePersistenceNodeFactory.js';
import { ToolsNodeFactory } from './ToolsNodeFactory.js';

@injectable()
export class AgentStateGraphFactory {
  constructor(
    private readonly modelNodeFactory: ModelNodeFactory,
    private readonly toolsNodeFactory: ToolsNodeFactory,
    private readonly toolCallAnnouncementNodeFactory: ToolCallAnnouncementNodeFactory,
    private readonly toolResponsePersistenceNodeFactory: ToolResponsePersistenceNodeFactory,
  ) {}

  create({
    tools,
    announceAfterExecution,
    llm,
    announceToolCall,
  }: {
    tools: (StructuredTool | Tool)[];
    announceAfterExecution?: ReadonlySet<string>;
    llm: ChatOpenAI;
    announceToolCall: AnnounceToolCall;
  }) {
    const model = llm.bindTools(tools);
    const execute = this.toolsNodeFactory.create(tools);
    const announce = this.toolCallAnnouncementNodeFactory.create(
      announceToolCall,
      announceAfterExecution,
    );

    function routeModelReply({ messages }: typeof StateAnnotation.State) {
      const lastMessage = messages.at(-1);
      if (!AIMessage.isInstance(lastMessage)) return END;
      const calls = lastMessage.tool_calls;
      if (!calls?.length) return END;
      return calls.some(({ name }) => announceAfterExecution?.has(name))
        ? 'executeBeforeAnnouncement'
        : 'toolCallAnnouncement';
    }

    return new StateGraph(StateAnnotation)
      .addNode('model', this.modelNodeFactory.create(model))
      .addNode('toolCallAnnouncement', announce)
      .addNode('tools', execute)
      .addNode('executeBeforeAnnouncement', execute)
      .addNode('announceResults', announce)
      .addNode('toolResponsePersistence', this.toolResponsePersistenceNodeFactory.create())
      .addEdge(START, 'model')
      .addConditionalEdges('model', routeModelReply, [
        'toolCallAnnouncement',
        'executeBeforeAnnouncement',
        END,
      ])
      .addEdge('toolCallAnnouncement', 'tools')
      .addEdge('tools', 'toolResponsePersistence')
      .addEdge('executeBeforeAnnouncement', 'announceResults')
      .addEdge('announceResults', 'toolResponsePersistence')
      .addEdge('toolResponsePersistence', 'model')
      .compile();
  }
}
