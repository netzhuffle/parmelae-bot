import { StructuredTool, Tool } from '@langchain/core/tools';

export interface Identity {
  readonly name: string;

  readonly systemPrompt: string;

  /** The number of chat messages to send as the main conversation. */
  readonly conversationLength: number;

  /** Tools available to this identity. Merged with global tools during agent creation. */
  readonly tools: readonly (StructuredTool | Tool)[];
}
