import { injectable } from 'inversify';

import { PrismaClient } from '../../generated/prisma/client.js';
import { Rarity } from '../../generated/prisma/enums.js';
import { PokemonTcgPocketDatabaseError } from '../Errors/PokemonTcgPocketDatabaseError.js';

@injectable()
export class PokemonTcgPocketProbabilityRepository {
  constructor(private readonly prisma: PrismaClient) {}

  private formatError(error: unknown): string {
    if (error instanceof Error) {
      return error.message;
    }
    return String(error);
  }

  /**
   * Count cards by booster and rarity, filtering by the isSixPackOnly flag.
   *
   * Used by flag-based filtering strategies (sixthCardFilterMode === 'flag-based')
   * where card selection depends on the isSixPackOnly flag.
   *
   * @param boosterId - The booster to count cards in
   * @param rarity - The rarity to count
   * @param isSixPackOnly - Whether to count only six-pack-only cards (true) or exclude them (false)
   * @returns Promise resolving to the count of matching cards
   */
  async countByBoosterRarityFilteringSixPackFlag(
    boosterId: number,
    rarity: Rarity,
    isSixPackOnly: boolean,
  ): Promise<number> {
    try {
      return await this.prisma.pokemonCard.count({
        where: {
          rarity,
          isSixPackOnly,
          boosters: {
            some: {
              id: boosterId,
            },
          },
        },
      });
    } catch (error) {
      throw new PokemonTcgPocketDatabaseError(
        'count',
        'cards by booster rarity filtering six-pack flag',
        this.formatError(error),
      );
    }
  }

  /**
   * Count cards by booster and rarity, ignoring the isSixPackOnly flag.
   *
   * Used by rarity-based filtering strategies (sixthCardFilterMode === 'rarity-based' or undefined)
   * where card selection is based purely on rarity, not the isSixPackOnly flag.
   * Applies to normal pack slots (1-5) and slot 6 when using rarity-based filtering.
   *
   * @param boosterId - The booster to count cards in
   * @param rarity - The rarity to count
   * @returns Promise resolving to the count of matching cards (including all cards regardless of isSixPackOnly flag)
   */
  async countByBoosterRarity(boosterId: number, rarity: Rarity): Promise<number> {
    try {
      return await this.prisma.pokemonCard.count({
        where: {
          rarity,
          boosters: {
            some: {
              id: boosterId,
            },
          },
        },
      });
    } catch (error) {
      throw new PokemonTcgPocketDatabaseError(
        'count',
        'cards by booster rarity',
        this.formatError(error),
      );
    }
  }

  async countGodPackEligibleByBooster(
    boosterId: number,
    godPackRarities: ReadonlySet<Rarity>,
    excludeSixPackOnly: boolean,
  ): Promise<number> {
    try {
      const godPackRaritiesArray = Array.from(godPackRarities);

      return await this.prisma.pokemonCard.count({
        where: {
          AND: [
            {
              rarity: {
                in: godPackRaritiesArray,
              },
            },
            {
              isSixPackOnly: excludeSixPackOnly ? false : undefined,
            },
            {
              boosters: {
                some: {
                  id: boosterId,
                },
              },
            },
            {
              OR: [{ godPackBoosterId: null }, { godPackBoosterId: boosterId }],
            },
          ],
        },
      });
    } catch (error) {
      throw new PokemonTcgPocketDatabaseError(
        'count',
        'god pack eligible cards by booster',
        this.formatError(error),
      );
    }
  }
}
