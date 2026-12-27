import { beforeEach, describe, it, mock, expect } from 'bun:test';

import { TelegramError } from 'telegraf';

import { Commands } from './Command.js';
import { CommandService } from './CommandService.js';
import { ReplyGenerator } from './MessageGenerators/ReplyGenerator.js';
import { TelegramMessageWithReplyTo } from './Repositories/Types.js';
import { StreamingTextSink } from './StreamingTextSink.js';

describe('CommandService', () => {
  let commandService: CommandService;
  let replyGenerator: ReplyGenerator;

  beforeEach(() => {
    replyGenerator = {
      generate: mock(),
    } as unknown as ReplyGenerator;
    commandService = new CommandService(replyGenerator);
  });

  it('should return comment when asked for comment', async () => {
    const messageToReplyTo = {
      id: 123,
      telegramMessageId: 123,
      chatId: BigInt(456),
      fromId: BigInt(999),
      sentAt: new Date(),
      editedAt: null,
      replyToMessageId: null,
      text: 'some message text',
      imageFileId: null,
      stickerFileId: null,
      toolCalls: null,
      messageAfterToolCallsId: null,
    };
    const message: TelegramMessageWithReplyTo = {
      id: 234,
      telegramMessageId: 234,
      chatId: BigInt(456),
      fromId: BigInt(789),
      sentAt: new Date(),
      editedAt: null,
      replyToMessageId: 123,
      text: '/comment',
      imageFileId: null,
      stickerFileId: null,
      toolCalls: null,
      messageAfterToolCallsId: null,
      replyToMessage: messageToReplyTo,
    };
    const streamedText: string[] = [];
    const streamSink: StreamingTextSink = {
      appendText: async (text) => {
        streamedText.push(text);
      },
      reset: async () => {
        return;
      },
    };
    const release = mock(async () => undefined);
    replyGenerator.generate = mock<ReplyGenerator['generate']>(
      async (request, announceToolCall, _stream, conversationMessageId) => {
        expect(request).toBe(message);
        expect(conversationMessageId).toBe(messageToReplyTo.id);
        const messageId = await announceToolCall('Using tool X', release);
        expect(messageId).toBeNull();
        return {
          text: 'This is a comment',
          toolCallMessageIds: [],
        };
      },
    );

    const send = mock(async (_text: string) => 42);
    await commandService.execute(Commands.Comment, message, send, streamSink);
    expect(send.mock.calls).toEqual([['Using tool X\nThis is a comment']]);
    expect(streamedText).toEqual(['Using tool X\n']);
    expect(release).not.toHaveBeenCalled();

    send.mockRejectedValueOnce(new Error('Unknown outcome'));
    await expect(commandService.execute(Commands.Comment, message, send)).rejects.toThrow(
      'Unknown outcome',
    );
    expect(release).not.toHaveBeenCalled();

    send.mockRejectedValueOnce(new TelegramError({ error_code: 403, description: 'Forbidden' }));
    await expect(commandService.execute(Commands.Comment, message, send)).rejects.toThrow(
      'Forbidden',
    );
    expect(release).toHaveBeenCalledTimes(1);
  });
});
