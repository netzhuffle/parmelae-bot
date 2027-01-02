import { expect, test } from 'bun:test';

import { AIMessage } from '@langchain/core/messages';
import { DynamicTool } from '@langchain/core/tools';
import { GraphInterrupt } from '@langchain/langgraph';

import { ToolsNodeFactory } from './ToolsNodeFactory.js';

const calls = ['first', 'second'].map((name) => ({ name, id: name, args: { input: name } }));
const input = { messages: [new AIMessage({ content: '', tool_calls: calls })] };

function tools(error: Error) {
  return new ToolsNodeFactory().create([
    new DynamicTool({
      name: 'first',
      description: 'Fails',
      func: async () => {
        throw error;
      },
    }),
    new DynamicTool({ name: 'second', description: 'Echoes', func: async (value) => value }),
  ]);
}

test('a failed tool preserves the other result in the same turn', async () => {
  expect(await tools(new Error('private')).invoke(input)).toMatchObject({
    messages: [
      { tool_call_id: 'first', status: 'error', content: 'Error: The tool failed.' },
      { tool_call_id: 'second', content: 'second' },
    ],
  });
});

test('a graph interrupt still stops the turn', async () => {
  await expect(tools(new GraphInterrupt()).invoke(input)).rejects.toBeInstanceOf(GraphInterrupt);
});
