import { PokemonTcgPocketError } from './PokemonTcgPocketError.js';

export class PokemonTcgPocketNotFoundError extends PokemonTcgPocketError {
  constructor(entityType: string, identifier: string) {
    super(`${entityType} ${identifier} not found`);
    this.name = 'PokemonTcgPocketNotFoundError';
  }
}
