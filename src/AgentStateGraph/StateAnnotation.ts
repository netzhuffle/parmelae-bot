import { BaseMessage } from '@langchain/core/messages';
import { AIMessage } from '@langchain/core/messages';
import { Annotation } from '@langchain/langgraph';

export interface ToolExecutionState {
  announcementMessageId?: number;
  originalAIMessage?: AIMessage;
  currentToolCallIds?: string[];
}

export const StateAnnotation = Annotation.Root({
  messages: Annotation<BaseMessage[]>({
    reducer: (x, y) => x.concat(y),
  }),
  toolExecution: Annotation<ToolExecutionState>({
    reducer: (x, y) => ({
      ...x,
      ...y,
    }),
  }),
  toolCallMessageIds: Annotation<number[]>({
    reducer: (x, y) => x.concat(y),
    default: () => [],
  }),
});
