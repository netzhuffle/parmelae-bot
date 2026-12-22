import { PokemonTcgPocketError } from './PokemonTcgPocketError.js';

export class PokemonTcgPocketInvalidRarityError extends PokemonTcgPocketError {
  constructor(symbol: string) {
    super(`Invalid rarity symbol: ${symbol}`);
    this.name = 'PokemonTcgPocketInvalidRarityError';
  }
}
