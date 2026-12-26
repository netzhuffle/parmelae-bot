import { AIMessage } from '@langchain/core/messages';
import { injectable } from 'inversify';

import { formatToolCallAnnouncement } from '../ToolCallAnnouncement.js';
import type { ScheduleMessageTool } from '../Tools/ScheduleMessageTool.js';
import { StateAnnotation } from './StateAnnotation.js';

/**
 * Factory for creating a node that announces tool calls in a unified, content-aware format.
 * Combines all tool calls for a message into a single announcement, with AIMessage content as the first line if present.
 * Stores context for later persistence of tool calls and responses.
 */
@injectable()
export class ToolCallAnnouncementNodeFactory {
  /**
   * Creates the node for announcing tool calls.
   * @param announceToolCall - The function to call with the announcement string. Returns the database message ID, or null if no message was stored.
   */
  create(
    announceToolCall: (text: string) => Promise<number | null>,
    schedule?: ScheduleMessageTool,
  ) {
    return async ({ messages }: typeof StateAnnotation.State) => {
      const lastMessage = messages[messages.length - 1] as AIMessage;
      const toolCalls = (lastMessage.tool_calls ?? []).filter(
        (call) => !schedule?.hasAnnouncement(call),
      );
      const content = typeof lastMessage.content === 'string' ? lastMessage.content : '';
      const announcement = formatToolCallAnnouncement(toolCalls);
      const text = [content, announcement].filter((part) => part.trim()).join('\n');

      if (text) {
        const messageId = await announceToolCall(text);

        if (messageId !== null && toolCalls.length > 0) {
          return {
            toolExecution: {
              announcementMessageId: messageId,
              originalAIMessage: lastMessage,
              currentToolCallIds: toolCalls
                .map((tc) => tc.id)
                .filter((id): id is string => id !== undefined),
            },
            toolCallMessageIds: [messageId],
          };
        }
      }

      return {};
    };
  }
}
