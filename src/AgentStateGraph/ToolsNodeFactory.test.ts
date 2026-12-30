import { describe, it, mock, expect } from 'bun:test';

import { DynamicTool, StructuredTool } from '@langchain/core/tools';
import { ToolNode } from '@langchain/langgraph/prebuilt';

import { ToolsNodeFactory } from './ToolsNodeFactory.js';

void mock.module('@langchain/langgraph/prebuilt', () => ({
  ToolNode: mock((tools: StructuredTool[]) => ({ tools })),
}));

describe('ToolsNodeFactory', () => {
  it('returns a ToolNode constructed with the provided tools', () => {
    const tools: StructuredTool[] = [
      new DynamicTool({ name: 'tool1', description: 'tool1', func: async (input) => input }),
      new DynamicTool({ name: 'tool2', description: 'tool2', func: async (input) => input }),
    ];
    const factory = new ToolsNodeFactory();

    const node = factory.create(tools);

    expect(ToolNode).toHaveBeenCalledWith(tools);
    expect(node.tools).toBe(tools);
  });
});
