import { AIMessage } from '@langchain/core/messages';

interface AiMessageContentCarrier {
  content: unknown;
  contentBlocks?: unknown;
}

function isTextBlock(block: unknown): block is { type: 'text'; text: string } {
  return (
    typeof block === 'object' &&
    block !== null &&
    'type' in block &&
    block.type === 'text' &&
    'text' in block &&
    typeof block.text === 'string'
  );
}

/** Extracts plain text from AI message content-like values. */
export function getAiMessageTextChunkContent(message: AiMessageContentCarrier): string {
  if (typeof message.content === 'string') return message.content;

  const blocks = Array.isArray(message.content) ? message.content : message.contentBlocks;
  if (!Array.isArray(blocks)) return '';
  return blocks
    .filter(isTextBlock)
    .map((block) => block.text)
    .join('\n');
}

/** Extracts plain text from an AI message across both Completions and Responses API shapes. */
export function getAiMessageTextContent(message: AIMessage): string {
  return getAiMessageTextChunkContent(message);
}

/** Finds the last AI-authored text content in a LangGraph/LangChain message list. */
export function getLastAiMessageTextContent(messages: unknown[]): string | null {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];

    if (message instanceof AIMessage) {
      return getAiMessageTextChunkContent(message);
    }

    if (
      typeof message === 'object' &&
      message !== null &&
      'type' in message &&
      message.type === 'ai' &&
      'content' in message
    ) {
      return getAiMessageTextChunkContent(message);
    }
  }

  return null;
}
