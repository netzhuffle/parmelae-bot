import { injectable } from 'inversify';

import { Command, Commands } from './Command.js';
import { NotExhaustiveSwitchError } from './NotExhaustiveSwitchError.js';

@injectable()
export class CommandService {
  execute(command: Command): string {
    if (command === Commands.Unknown) {
      return 'Dieses Kommando ist unbekannt. Ich weiss nicht, was ich tun soll.';
    }
    if (command === Commands.Info) {
      return 'Sie können mich nach dem aktuellen Status von Minecraft fragen oder mich bitten, Skycreate zu starten, zu stoppen oder zu backuppen.';
    }
    throw new NotExhaustiveSwitchError(command);
  }
}
