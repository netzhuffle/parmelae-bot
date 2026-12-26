import { AIMessage } from '@langchain/core/messages';
import { StructuredTool, Tool } from '@langchain/core/tools';
import { END, START, StateGraph } from '@langchain/langgraph';
import { ChatOpenAI } from '@langchain/openai';
import { injectable } from 'inversify';

import type { ScheduleMessageTool } from '../Tools/ScheduleMessageTool.js';
import { ModelNodeFactory } from './ModelNodeFactory.js';
import { StateAnnotation } from './StateAnnotation.js';
import { ToolCallAnnouncementNodeFactory } from './ToolCallAnnouncementNodeFactory.js';
import { ToolResponsePersistenceNodeFactory } from './ToolResponsePersistenceNodeFactory.js';
import { ToolsNodeFactory } from './ToolsNodeFactory.js';

function routeModelReply({ messages }: typeof StateAnnotation.State) {
  const lastMessage = messages[messages.length - 1] as AIMessage;
  if (lastMessage.tool_calls?.length) {
    return 'toolCallAnnouncement';
  }
  return END;
}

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
    schedule,
    llm,
    announceToolCall,
  }: {
    tools: (StructuredTool | Tool)[];
    schedule?: ScheduleMessageTool;
    llm: ChatOpenAI;
    announceToolCall: (text: string) => Promise<number | null>;
  }) {
    const model = llm.bindTools(tools);

    return new StateGraph(StateAnnotation)
      .addNode('model', this.modelNodeFactory.create(model))
      .addNode(
        'toolCallAnnouncement',
        this.toolCallAnnouncementNodeFactory.create(announceToolCall, schedule),
      )
      .addNode('tools', this.toolsNodeFactory.create(tools))
      .addNode('toolResponsePersistence', this.toolResponsePersistenceNodeFactory.create(schedule))
      .addEdge(START, 'model')
      .addConditionalEdges('model', routeModelReply, ['toolCallAnnouncement', END])
      .addEdge('toolCallAnnouncement', 'tools')
      .addEdge('tools', 'toolResponsePersistence')
      .addEdge('toolResponsePersistence', 'model')
      .compile();
  }
}
