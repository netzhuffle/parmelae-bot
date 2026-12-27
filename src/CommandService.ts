import { injectable } from 'inversify';

import { Command, Commands } from './Command.js';
import { ReplyGenerator } from './MessageGenerators/ReplyGenerator.js';
import { NotExhaustiveSwitchError } from './NotExhaustiveSwitchError.js';
import { TelegramMessageWithReplyTo } from './Repositories/Types.js';
import { StreamingTextSink } from './StreamingTextSink.js';
import { isTelegramRejection } from './ToolCallAnnouncement.js';

@injectable()
export class CommandService {
  constructor(private readonly replyGenerator: ReplyGenerator) {}

  async execute(
    command: Command,
    message: TelegramMessageWithReplyTo,
    send: (text: string) => Promise<number>,
    streamSink?: StreamingTextSink,
  ): Promise<number> {
    if (command === Commands.Unknown) {
      return send('Dieses Kommando ist unbekannt. Ich weiss nicht, was ich tun soll.');
    }
    if (command === Commands.Info) {
      return send(
        'Sie können mich nach dem aktuellen Status von Minecraft fragen oder mich bitten, Skycreate zu starten, zu stoppen oder zu backuppen.',
      );
    }
    if (command === Commands.Comment) {
      if (!message.replyToMessage) {
        return send(
          'Ich würde Ihnen gerne einen Kommentar dazu abgeben, aber dazu müssen Sie mich in einer Antwort auf einen Text fragen, s’il vous plait.',
        );
      }
      const toolCalls: string[] = [];
      const releases: (() => Promise<void>)[] = [];
      const response = await this.replyGenerator.generate(
        message,
        async (text, release) => {
          toolCalls.push(text);
          if (release) releases.push(release);
          await streamSink?.appendText(text + '\n');
          return null;
        },
        streamSink,
        message.replyToMessage.id,
      );
      try {
        return await send([...toolCalls, response.text].join('\n'));
      } catch (error) {
        if (isTelegramRejection(error)) await Promise.all(releases.map((release) => release()));
        throw error;
      }
    }

    throw new NotExhaustiveSwitchError(command);
  }
}
