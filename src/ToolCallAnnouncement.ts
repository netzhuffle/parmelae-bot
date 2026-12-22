import type { ToolCall } from '@langchain/core/messages/tool';

import { INTERMEDIATE_ANSWER_TOOL_NAME } from './Tools/IntermediateAnswerTool.js';

export function formatToolCallAnnouncement(
  calls: ToolCall[],
  format: 'plain' | 'quoted' = 'plain',
): string {
  return calls
    .filter(({ name }) => name !== INTERMEDIATE_ANSWER_TOOL_NAME)
    .map(({ name, args }) => {
      const parameters = Object.entries(args ?? {})
        .filter(([, value]) => value !== null && value !== false && value !== '')
        .map(([key, value]) => {
          const text =
            format === 'quoted' && typeof value === 'string'
              ? JSON.stringify(value)
              : String(value);
          return `${key}: ${text}`;
        })
        .join(', ');
      return parameters ? `[${name}: {${parameters}}]` : `[${name}]`;
    })
    .join('\n');
}
