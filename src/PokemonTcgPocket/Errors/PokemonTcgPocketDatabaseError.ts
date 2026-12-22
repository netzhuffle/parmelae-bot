import { PokemonTcgPocketError } from './PokemonTcgPocketError.js';

export class PokemonTcgPocketDatabaseError extends PokemonTcgPocketError {
  constructor(operation: string, entity: string, details: Error | string) {
    super(`Failed to ${operation} ${entity}: ${details}`);
    this.name = 'PokemonTcgPocketDatabaseError';
  }
}
