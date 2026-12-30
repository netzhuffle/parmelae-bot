import { injectable } from 'inversify';

import { Command, Commands } from './Command.js';
import { NotExhaustiveSwitchError } from './NotExhaustiveSwitchError.js';

@injectable()
export class CommandService {
  execute(command: Command): string {
    switch (command) {
      case Commands.Unknown:
        return 'Dieses Kommando ist unbekannt. Ich weiss nicht, was ich tun soll.';
      case Commands.Info:
        return 'Sie können mich nach dem aktuellen Status von Minecraft fragen oder mich bitten, Skycreate zu starten, zu stoppen oder zu backuppen.';
      default:
        throw new NotExhaustiveSwitchError(command);
    }
  }
}
