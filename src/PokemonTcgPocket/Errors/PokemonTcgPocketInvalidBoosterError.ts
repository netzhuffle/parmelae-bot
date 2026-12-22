export class PokemonTcgPocketInvalidBoosterError extends Error {
  constructor(cardName: string, boosterNames: string) {
    super(`Card ${cardName} references non-existent boosters: ${boosterNames}`);
    this.name = 'PokemonTcgPocketInvalidBoosterError';
  }
}
