import { ToolMessage } from '@langchain/core/messages';
import type { ToolCall } from '@langchain/core/messages/tool';
import type { RunnableConfig } from '@langchain/core/runnables';
import { StructuredTool, Tool, ToolInputParsingException } from '@langchain/core/tools';
import { isGraphInterrupt } from '@langchain/langgraph';
import { ToolNode } from '@langchain/langgraph/prebuilt';
import { injectable } from 'inversify';

class SafeToolNode extends ToolNode {
  protected override async runTool(call: ToolCall, config: RunnableConfig) {
    try {
      return await super.runTool(call, config);
    } catch (error) {
      if (isGraphInterrupt(error)) throw error;
      return new ToolMessage({
        status: 'error',
        name: call.name,
        tool_call_id: call.id ?? '',
        content:
          error instanceof ToolInputParsingException
            ? `Error: ${error.message}\n Please fix your mistakes.`
            : 'Error: The tool failed.',
      });
    }
  }
}

@injectable()
export class ToolsNodeFactory {
  create(tools: (StructuredTool | Tool)[]) {
    return new SafeToolNode(tools, { handleToolErrors: false });
  }
}
