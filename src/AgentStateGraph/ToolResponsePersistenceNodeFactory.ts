import { ToolMessage } from '@langchain/core/messages';
import { inject, injectable } from 'inversify';

import { MessageRepository } from '../Repositories/MessageRepository.js';
import { StateAnnotation } from './StateAnnotation.js';

@injectable()
export class ToolResponsePersistenceNodeFactory {
  constructor(
    @inject(MessageRepository) private readonly messageRepository: Pick<
      MessageRepository,
      'updateToolCalls'
    >,
  ) {}

  create() {
    return async ({ messages, toolExecution }: typeof StateAnnotation.State) => {
      const { announcementMessageId, originalAIMessage, currentToolCallIds } = toolExecution || {};

      if (!announcementMessageId || !originalAIMessage || !currentToolCallIds?.length) {
        return {};
      }

      const responses = new Map(
        messages
          .filter((msg): msg is ToolMessage => msg instanceof ToolMessage)
          .map((msg) => [msg.tool_call_id, msg.content]),
      );
      const completed = (originalAIMessage.tool_calls ?? []).flatMap(({ id, name, args }) => {
        if (!id || !currentToolCallIds.includes(id)) return [];
        const content = responses.get(id);
        if (content === undefined) return [];
        return [
          {
            call: { id, name, args },
            response: {
              toolCallId: id,
              text: typeof content === 'string' ? content : JSON.stringify(content),
            },
          },
        ];
      });
      if (completed.length) {
        await this.messageRepository.updateToolCalls(
          announcementMessageId,
          completed.map((pair) => pair.call),
          completed.map((pair) => pair.response),
        );
      }
      return { toolExecution: {} };
    };
  }
}
