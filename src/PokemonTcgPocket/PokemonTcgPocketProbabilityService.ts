import { injectable } from 'inversify';

import { Rarity } from '../generated/prisma/enums.js';
import { PokemonCardModel } from '../generated/prisma/models/PokemonCard.js';
import { NotExhaustiveSwitchError } from '../NotExhaustiveSwitchError.js';
import { BabyAsPotentialSixthCardStrategy } from './PackProbabilityStrategies/BabyAsPotentialSixthCardStrategy.js';
import { FiveCardsStrategy } from './PackProbabilityStrategies/FiveCardsStrategy.js';
import { FiveCardsWithoutShinyStrategy } from './PackProbabilityStrategies/FiveCardsWithoutShinyStrategy.js';
import { FourCardGuaranteedExStrategy } from './PackProbabilityStrategies/FourCardGuaranteedExStrategy.js';
import { PackProbabilityStrategy } from './PackProbabilityStrategies/PackProbabilityStrategy.js';
import { ShinyAsPotentialSixthCardStrategy } from './PackProbabilityStrategies/ShinyAsPotentialSixthCardStrategy.js';
import {
  BoosterProbabilitiesType,
  DIAMOND_RARITIES as DIAMOND_RARITIES_ARRAY,
  TRADABLE_RARITIES as TRADABLE_RARITIES_ARRAY,
} from './PokemonTcgPocketService.js';
import { PokemonTcgPocketProbabilityRepository } from './Repositories/PokemonTcgPocketProbabilityRepository.js';

@injectable()
export class PokemonTcgPocketProbabilityService {
  private readonly DIAMOND_RARITIES = new Set<Rarity>(DIAMOND_RARITIES_ARRAY);

  private readonly TRADABLE_RARITIES = new Set<Rarity>(TRADABLE_RARITIES_ARRAY);

  constructor(
    private readonly fiveCardsWithoutShinyStrategy: FiveCardsWithoutShinyStrategy,
    private readonly fiveCardsStrategy: FiveCardsStrategy,
    private readonly babyAsPotentialSixthCardStrategy: BabyAsPotentialSixthCardStrategy,
    private readonly fourCardStrategy: FourCardGuaranteedExStrategy,
    private readonly shinyAsPotentialSixthCardStrategy: ShinyAsPotentialSixthCardStrategy,
    private readonly repository: PokemonTcgPocketProbabilityRepository,
  ) {}

  private getStrategy(probabilitiesType: BoosterProbabilitiesType): PackProbabilityStrategy {
    switch (probabilitiesType) {
      case BoosterProbabilitiesType.FIVE_CARDS_WITHOUT_SHINY:
        return this.fiveCardsWithoutShinyStrategy;
      case BoosterProbabilitiesType.FIVE_CARDS:
        return this.fiveCardsStrategy;
      case BoosterProbabilitiesType.BABY_AS_POTENTIAL_SIXTH_CARD:
        return this.babyAsPotentialSixthCardStrategy;
      case BoosterProbabilitiesType.FOUR_CARDS_WITH_GUARANTEED_EX:
        return this.fourCardStrategy;
      case BoosterProbabilitiesType.SHINY_AS_POTENTIAL_SIXTH_CARD:
        return this.shinyAsPotentialSixthCardStrategy;
      default:
        throw new NotExhaustiveSwitchError(probabilitiesType);
    }
  }

  calculateNewCardProbability(
    boosterCards: PokemonCardModel[],
    missingCards: PokemonCardModel[],
    probabilitiesType: BoosterProbabilitiesType,
    boosterId?: number,
  ): number {
    return this.calculateNewCardProbabilityForRarities(
      boosterCards,
      missingCards,
      () => true,
      this.getStrategy(probabilitiesType),
      boosterId,
    );
  }

  calculateNewDiamondCardProbability(
    boosterCards: PokemonCardModel[],
    missingCards: PokemonCardModel[],
    probabilitiesType: BoosterProbabilitiesType,
    boosterId?: number,
  ): number {
    return this.calculateNewCardProbabilityForRarities(
      boosterCards,
      missingCards,
      (card) => card.rarity !== null && this.DIAMOND_RARITIES.has(card.rarity),
      this.getStrategy(probabilitiesType),
      boosterId,
    );
  }

  /**
   * Calculates the probability of getting at least one new tradable card from a booster pack.
   * This considers cards with diamond rarities (including foil variants: ♢, ♢✦, ♢♢, ♢♢✦, ♢♢♢, ♢♢♢✦, ♢♢♢♢) and ☆.
   */
  calculateNewTradableCardProbability(
    boosterCards: PokemonCardModel[],
    missingCards: PokemonCardModel[],
    probabilitiesType: BoosterProbabilitiesType,
    boosterId?: number,
  ): number {
    return this.calculateNewCardProbabilityForRarities(
      boosterCards,
      missingCards,
      (card) => card.rarity !== null && this.TRADABLE_RARITIES.has(card.rarity),
      this.getStrategy(probabilitiesType),
      boosterId,
    );
  }

  async calculateSingleCardProbability(
    targetCard: PokemonCardModel,
    boosterId: number,
    probabilitiesType: BoosterProbabilitiesType,
  ): Promise<number> {
    const strategy = this.getStrategy(probabilitiesType);

    const normalProb = await this.calculateNormalPackSingleCardProbability(
      targetCard,
      boosterId,
      strategy,
    );
    const godProb = await this.calculateGodPackSingleCardProbability(
      targetCard,
      boosterId,
      strategy,
    );

    const sixPackProb =
      strategy.packWeights.six !== undefined
        ? await this.calculateSixPackSingleCardProbability(targetCard, boosterId, strategy)
        : undefined;

    return this.combinePackProbabilities(normalProb, godProb, sixPackProb, strategy.packWeights);
  }

  private calculateNewCardProbabilityForRarities(
    boosterCards: PokemonCardModel[],
    missingCards: PokemonCardModel[],
    rarityFilter: (card: PokemonCardModel) => boolean,
    strategy: PackProbabilityStrategy,
    boosterId?: number,
  ): number {
    const filteredBoosterCards = boosterCards.filter(rarityFilter);
    const filteredMissingCards = missingCards.filter(rarityFilter);

    if (filteredBoosterCards.length === 0 || filteredMissingCards.length === 0) {
      return 0.0;
    }

    const normalPackChance = this.computeNormalPackChance(
      filteredBoosterCards,
      filteredMissingCards,
      strategy,
    );
    const godPackChance = this.computeGodPackChance(
      filteredBoosterCards,
      filteredMissingCards,
      strategy,
      boosterId,
    );

    const sixPackChance =
      strategy.packWeights.six !== undefined
        ? this.computeSixPackChance(filteredBoosterCards, filteredMissingCards, strategy)
        : undefined;

    return this.combinePackProbabilities(
      normalPackChance,
      godPackChance,
      sixPackChance,
      strategy.packWeights,
    );
  }

  private combinePackProbabilities(
    normalPackChance: number,
    godPackChance: number,
    sixPackChance: number | undefined,
    packWeights: {
      readonly normal: number;
      readonly god: number;
      readonly six?: number;
    },
  ): number {
    const base = packWeights.normal * normalPackChance + packWeights.god * godPackChance;
    if (packWeights.six !== undefined && sixPackChance !== undefined) {
      return base + packWeights.six * sixPackChance;
    }
    return base;
  }

  private computeNormalPackChance(
    boosterCards: PokemonCardModel[],
    missingCards: PokemonCardModel[],
    strategy: PackProbabilityStrategy,
  ): number {
    let probabilityNoNewCard = 1.0;
    for (let slot = 1; slot <= strategy.cardsPerPack; slot++) {
      const distribution =
        strategy.slotDistributions[slot as keyof typeof strategy.slotDistributions];
      if (!distribution) {
        throw new Error(`Slot ${slot} not defined for strategy`);
      }
      const pNoNewInSlot = this.computeNoNewCardProbabilityForSlot(
        distribution,
        boosterCards,
        missingCards,
        strategy,
      );
      probabilityNoNewCard *= pNoNewInSlot;
    }

    return 1.0 - probabilityNoNewCard;
  }

  private computeSixPackChance(
    boosterCards: PokemonCardModel[],
    missingCards: PokemonCardModel[],
    strategy: PackProbabilityStrategy,
  ): number {
    const probabilityNoNewCardSlots1to5 =
      1.0 - this.computeNormalPackChance(boosterCards, missingCards, strategy);

    const pNewInSixth = this.computeNewCardProbabilityInSixthSlot(
      boosterCards,
      missingCards,
      strategy,
    );

    const probabilityNoNewCardInSixPack = probabilityNoNewCardSlots1to5 * (1.0 - pNewInSixth);
    return 1.0 - probabilityNoNewCardInSixPack;
  }

  private computeGodPackChance(
    boosterCards: PokemonCardModel[],
    missingCards: PokemonCardModel[],
    strategy: PackProbabilityStrategy,
    boosterId?: number,
  ): number {
    const { godPackCards, missingGodPackCards } = this.filterGodPackCards(
      boosterCards,
      missingCards,
      strategy,
      boosterId,
    );

    if (godPackCards.length === 0 || missingGodPackCards.length === 0) {
      return 0.0;
    }

    const probabilityNewCardInOneSlot = missingGodPackCards.length / godPackCards.length;
    const probabilityNoNewCardInOneSlot = 1.0 - probabilityNewCardInOneSlot;
    const probabilityNoNewCardInPack = Math.pow(
      probabilityNoNewCardInOneSlot,
      strategy.cardsPerPack,
    );

    return 1.0 - probabilityNoNewCardInPack;
  }

  private filterGodPackCards(
    boosterCards: PokemonCardModel[],
    missingCards: PokemonCardModel[],
    strategy: PackProbabilityStrategy,
    boosterId?: number,
  ): {
    godPackCards: PokemonCardModel[];
    missingGodPackCards: PokemonCardModel[];
  } {
    const godPackCards = boosterCards.filter((card) =>
      this.isGodPackCard(card, strategy, boosterId),
    );
    const missingGodPackCards = missingCards.filter((card) =>
      this.isGodPackCard(card, strategy, boosterId),
    );

    return { godPackCards, missingGodPackCards };
  }

  private isGodPackCard(
    card: PokemonCardModel,
    strategy: PackProbabilityStrategy,
    boosterId?: number,
  ): boolean {
    if (card.rarity === null || !strategy.godPackRarities.has(card.rarity)) {
      return false;
    }

    return (
      (strategy.sixthCardFilterMode !== 'flag-based' || !card.isSixPackOnly) &&
      (card.godPackBoosterId === null || card.godPackBoosterId === boosterId)
    );
  }

  private computeNewCardProbabilityInSixthSlot(
    boosterCards: PokemonCardModel[],
    missingCards: PokemonCardModel[],
    strategy: PackProbabilityStrategy,
  ): number {
    if (!strategy.sixthCardFilterMode) {
      return 0.0;
    }

    const slot6Distribution = strategy.slotDistributions[6];
    if (!slot6Distribution) {
      return 0.0;
    }

    let probabilityNewCard = 0.0;

    for (const [rarity, weight] of slot6Distribution) {
      let allCards: PokemonCardModel[];
      let missingCardsInRarity: PokemonCardModel[];

      if (strategy.sixthCardFilterMode === 'flag-based') {
        allCards = boosterCards.filter((c) => c.isSixPackOnly && c.rarity === rarity);
        missingCardsInRarity = missingCards.filter((c) => c.isSixPackOnly && c.rarity === rarity);
      } else {
        allCards = boosterCards.filter((c) => c.rarity === rarity);
        missingCardsInRarity = missingCards.filter((c) => c.rarity === rarity);
      }

      if (allCards.length > 0) {
        probabilityNewCard += weight * (missingCardsInRarity.length / allCards.length);
      }
    }

    return probabilityNewCard;
  }

  private probabilityOfNewCardInRarity(
    rarity: Rarity,
    boosterCards: PokemonCardModel[],
    missingCards: PokemonCardModel[],
    strategy: PackProbabilityStrategy,
  ): number {
    const isFlagBasedFiltering = strategy.sixthCardFilterMode === 'flag-based';

    const rarityMatches = (card: PokemonCardModel) => card.rarity === rarity;
    const rarityMatchesAndNotSixPackOnly = (card: PokemonCardModel) =>
      card.rarity === rarity && !card.isSixPackOnly;

    const cardFilter = isFlagBasedFiltering ? rarityMatchesAndNotSixPackOnly : rarityMatches;

    const cardsInRarity = boosterCards.filter(cardFilter);
    const missingCardsInRarity = missingCards.filter(cardFilter);

    if (cardsInRarity.length === 0) {
      return 0.0;
    }

    return missingCardsInRarity.length / cardsInRarity.length;
  }

  private computeNoNewCardProbabilityForSlot(
    distribution: ReadonlyMap<Rarity, number>,
    boosterCards: PokemonCardModel[],
    missingCards: PokemonCardModel[],
    strategy: PackProbabilityStrategy,
  ): number {
    let probabilityNewCard = 0.0;

    for (const [rarity, probability] of distribution) {
      const probabilityNewCardInRarity = this.probabilityOfNewCardInRarity(
        rarity,
        boosterCards,
        missingCards,
        strategy,
      );
      probabilityNewCard += probability * probabilityNewCardInRarity;
    }

    return 1 - probabilityNewCard;
  }

  private async calculateNormalPackSingleCardProbability(
    targetCard: PokemonCardModel,
    boosterId: number,
    strategy: PackProbabilityStrategy,
  ): Promise<number> {
    const slotProbabilities = await Promise.all(
      Array.from({ length: strategy.cardsPerPack }, (_, index) => index + 1).map(async (slot) => {
        const distribution =
          strategy.slotDistributions[slot as keyof typeof strategy.slotDistributions];
        if (!distribution) {
          throw new Error(`Slot ${slot} not defined for strategy`);
        }

        return this.calculateSlotProbabilityFromDistribution(
          targetCard,
          distribution,
          boosterId,
          strategy,
        );
      }),
    );

    const probabilityNoTarget = slotProbabilities.reduce(
      (currentProbability, slotProbability) => currentProbability * (1.0 - slotProbability),
      1.0,
    );

    return 1.0 - probabilityNoTarget;
  }

  private async calculateGodPackSingleCardProbability(
    targetCard: PokemonCardModel,
    boosterId: number,
    strategy: PackProbabilityStrategy,
  ): Promise<number> {
    if (!this.isGodPackCard(targetCard, strategy, boosterId)) {
      return 0.0;
    }

    const godPackEligibleCount = await this.repository.countGodPackEligibleByBooster(
      boosterId,
      strategy.godPackRarities,
      strategy.sixthCardFilterMode === 'flag-based',
    );
    if (godPackEligibleCount === 0) return 0.0;

    const probNotGettingCard = Math.pow(
      (godPackEligibleCount - 1) / godPackEligibleCount,
      strategy.cardsPerPack,
    );

    return 1.0 - probNotGettingCard;
  }

  private async calculateSixPackSingleCardProbability(
    targetCard: PokemonCardModel,
    boosterId: number,
    strategy: PackProbabilityStrategy,
  ): Promise<number> {
    const probabilityNoTarget15 =
      1.0 - (await this.calculateNormalPackSingleCardProbability(targetCard, boosterId, strategy));

    let slot6Prob = 0.0;
    if (strategy.sixthCardFilterMode) {
      slot6Prob = await this.calculateSixthSlotProbability(targetCard, boosterId, strategy);
    }

    return 1.0 - probabilityNoTarget15 * (1.0 - slot6Prob);
  }

  private async calculateSlotProbabilityFromDistribution(
    targetCard: PokemonCardModel,
    distribution: ReadonlyMap<Rarity, number>,
    boosterId: number,
    strategy: PackProbabilityStrategy,
  ): Promise<number> {
    if (!targetCard.rarity) {
      return 0.0;
    }

    const shouldExcludeSixPackOnly = strategy.sixthCardFilterMode === 'flag-based';
    if (shouldExcludeSixPackOnly && targetCard.isSixPackOnly) {
      return 0.0;
    }

    const rarityWeight = distribution.get(targetCard.rarity);
    if (!rarityWeight) {
      return 0.0;
    }

    const count = shouldExcludeSixPackOnly
      ? await this.repository.countByBoosterRarityFilteringSixPackFlag(
          boosterId,
          targetCard.rarity,
          false,
        )
      : await this.repository.countByBoosterRarity(boosterId, targetCard.rarity);
    return count > 0 ? rarityWeight * (1.0 / count) : 0.0;
  }

  private async calculateSixthSlotProbability(
    targetCard: PokemonCardModel,
    boosterId: number,
    strategy: PackProbabilityStrategy,
  ): Promise<number> {
    if (!targetCard.rarity) {
      return 0.0;
    }

    const slot6Distribution = strategy.slotDistributions[6];
    if (!slot6Distribution) {
      return 0.0;
    }

    const rarityWeight = slot6Distribution.get(targetCard.rarity);
    if (!rarityWeight || rarityWeight === 0.0) {
      return 0.0;
    }

    let count: number;
    if (strategy.sixthCardFilterMode === 'flag-based') {
      if (!targetCard.isSixPackOnly) return 0.0;
      count = await this.repository.countByBoosterRarityFilteringSixPackFlag(
        boosterId,
        targetCard.rarity,
        true,
      );
    } else {
      count = await this.repository.countByBoosterRarity(boosterId, targetCard.rarity);
    }

    return count > 0 ? rarityWeight * (1.0 / count) : 0.0;
  }
}
