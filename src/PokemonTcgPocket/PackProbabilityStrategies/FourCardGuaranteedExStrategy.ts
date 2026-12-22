import { injectable } from 'inversify';

import { Rarity } from '../../generated/prisma/enums.js';
import { PackProbabilityStrategy } from './PackProbabilityStrategy.js';

@injectable()
export class FourCardGuaranteedExStrategy implements PackProbabilityStrategy {
  readonly cardsPerPack = 4;
  readonly packWeights = {
    normal: 0.9995,
    god: 0.0005,
  } as const;

  private readonly slot1Distribution = new Map<Rarity, number>([[Rarity.ONE_DIAMOND, 1.0]]);

  private readonly slot2Distribution = new Map<Rarity, number>([
    [Rarity.ONE_DIAMOND, 0.1773],
    [Rarity.TWO_DIAMONDS, 0.8227],
  ]);

  private readonly slot3Distribution = new Map<Rarity, number>([
    [Rarity.ONE_DIAMOND_FOIL, 0.23021],
    [Rarity.TWO_DIAMONDS_FOIL, 0.17986],
    [Rarity.THREE_DIAMONDS, 0.31663],
    [Rarity.THREE_DIAMONDS_FOIL, 0.08996],
    [Rarity.ONE_STAR, 0.12858],
    [Rarity.TWO_STARS, 0.025],
    [Rarity.THREE_STARS, 0.01111],
    [Rarity.TWO_SHINY, 0.01667],
    [Rarity.CROWN, 0.00198],
  ]);

  private readonly slot4Distribution = new Map<Rarity, number>([[Rarity.FOUR_DIAMONDS, 1.0]]);

  readonly slotDistributions = {
    1: this.slot1Distribution,
    2: this.slot2Distribution,
    3: this.slot3Distribution,
    4: this.slot4Distribution,
  } as const;

  readonly godPackRarities = new Set<Rarity>([
    Rarity.ONE_STAR,
    Rarity.TWO_STARS,
    Rarity.THREE_STARS,
    Rarity.TWO_SHINY,
    Rarity.CROWN,
  ]);
}
