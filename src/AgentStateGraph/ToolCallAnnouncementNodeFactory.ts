import { AIMessage, ToolMessage } from '@langchain/core/messages';
import { injectable } from 'inversify';

import {
  type AnnounceToolCall,
  formatToolCallAnnouncement,
  sendToolCallAnnouncement,
  ToolAnnouncementClaim,
} from '../ToolCallAnnouncement.js';
import { StateAnnotation } from './StateAnnotation.js';

@injectable()
export class ToolCallAnnouncementNodeFactory {
  create(announceToolCall: AnnounceToolCall, announceAfterExecution?: ReadonlySet<string>) {
    return async ({ messages }: typeof StateAnnotation.State) => {
      const originalAIMessage = messages.findLast((message) => AIMessage.isInstance(message));
      if (!originalAIMessage) return {};
      const index = messages.lastIndexOf(originalAIMessage);
      const claims = new Map<string, ToolAnnouncementClaim>();
      for (const message of messages.slice(index + 1)) {
        if (message instanceof ToolMessage && message.artifact instanceof ToolAnnouncementClaim) {
          claims.set(message.tool_call_id, message.artifact);
        }
      }
      const calls = originalAIMessage.tool_calls ?? [];
      const toolCalls = calls.filter(
        ({ name, id }) => !announceAfterExecution?.has(name) || (id && claims.has(id)),
      );
      if (calls.length && !toolCalls.length) return {};

      const content =
        toolCalls.length === calls.length && typeof originalAIMessage.content === 'string'
          ? originalAIMessage.content
          : '';
      const announcement = formatToolCallAnnouncement(toolCalls);
      const text = [content, announcement].filter((part) => part.trim()).join('\n');
      if (!text) return {};

      const messageId = await sendToolCallAnnouncement(announceToolCall, text, [
        ...claims.values(),
      ]);
      if (messageId === null || !toolCalls.length) return {};

      return {
        toolExecution: {
          announcementMessageId: messageId,
          originalAIMessage,
          currentToolCallIds: toolCalls
            .map((tc) => tc.id)
            .filter((id): id is string => id !== undefined),
        },
        toolCallMessageIds: [messageId],
      };
    };
  }
}
