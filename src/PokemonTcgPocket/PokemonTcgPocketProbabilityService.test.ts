import { describe, it, beforeEach, expect } from 'bun:test';

import { Rarity } from '../generated/prisma/enums.js';
import { PokemonCardModel } from '../generated/prisma/models/PokemonCard.js';
import { PokemonTcgPocketProbabilityRepositoryFake } from './Fakes/PokemonTcgPocketProbabilityRepositoryFake.js';
import { BabyAsPotentialSixthCardStrategy } from './PackProbabilityStrategies/BabyAsPotentialSixthCardStrategy.js';
import { FiveCardsStrategy } from './PackProbabilityStrategies/FiveCardsStrategy.js';
import { FiveCardsWithoutShinyStrategy } from './PackProbabilityStrategies/FiveCardsWithoutShinyStrategy.js';
import { FourCardGuaranteedExStrategy } from './PackProbabilityStrategies/FourCardGuaranteedExStrategy.js';
import { ShinyAsPotentialSixthCardStrategy } from './PackProbabilityStrategies/ShinyAsPotentialSixthCardStrategy.js';
import { PokemonTcgPocketProbabilityService } from './PokemonTcgPocketProbabilityService.js';
import { BoosterProbabilitiesType } from './PokemonTcgPocketService.js';
import { PokemonTcgPocketProbabilityRepository } from './Repositories/PokemonTcgPocketProbabilityRepository.js';
import { PokemonCardWithRelations } from './Repositories/Types.js';

function setupRepositoryForProbabilityTests(
  repository: PokemonTcgPocketProbabilityRepositoryFake,
): {
  setCount: (rarity: Rarity, isSixPackOnly: boolean, count: number) => void;
  setCountIncludingSixPackOnly: (rarity: Rarity, count: number) => void;
  setGodPackEligibleCount: (count: number) => void;
} {
  return {
    setCount(rarity: Rarity, isSixPackOnly: boolean, count: number): void {
      repository.setCountByRarity(rarity, isSixPackOnly, count);
    },
    setCountIncludingSixPackOnly(rarity: Rarity, count: number): void {
      repository.setCountIncludingSixPackOnly(rarity, count);
    },
    setGodPackEligibleCount(count: number): void {
      repository.countGodPackEligibleByBoosterReturnValue = count;
    },
  };
}

describe('PokemonTcgPocketProbabilityService', () => {
  let service: PokemonTcgPocketProbabilityService;

  beforeEach(() => {
    const probabilityRepository = new PokemonTcgPocketProbabilityRepositoryFake();
    service = new PokemonTcgPocketProbabilityService(
      new FiveCardsWithoutShinyStrategy(),
      new FiveCardsStrategy(),
      new BabyAsPotentialSixthCardStrategy(),
      new FourCardGuaranteedExStrategy(),
      new ShinyAsPotentialSixthCardStrategy(),
      probabilityRepository as unknown as PokemonTcgPocketProbabilityRepository,
    );
  });

  describe('Normal booster probabilities', () => {
    it('should calculate correct probabilities for normal boosters', () => {
      const boosterCards: PokemonCardModel[] = [
        createCard(Rarity.TWO_DIAMONDS),
        createCard(Rarity.THREE_DIAMONDS),
        createCard(Rarity.FOUR_DIAMONDS),
        createCard(Rarity.ONE_STAR),
        createCard(Rarity.TWO_STARS),
        createCard(Rarity.THREE_STARS),
        createCard(Rarity.CROWN),
      ];

      const missingCards = [...boosterCards];

      const probability = service.calculateNewCardProbability(
        boosterCards,
        missingCards,
        BoosterProbabilitiesType.FIVE_CARDS_WITHOUT_SHINY,
      );

      expect(probability).toBeCloseTo(1.0, 5);
    });

    it('should handle diamond card probabilities correctly', () => {
      const boosterCards: PokemonCardModel[] = [
        createCard(Rarity.TWO_DIAMONDS),
        createCard(Rarity.THREE_DIAMONDS),
        createCard(Rarity.FOUR_DIAMONDS),
      ];

      const missingCards = [...boosterCards];

      const probability = service.calculateNewDiamondCardProbability(
        boosterCards,
        missingCards,
        BoosterProbabilitiesType.FIVE_CARDS_WITHOUT_SHINY,
      );

      expect(probability).toBeGreaterThan(0.99);
    });
  });

  describe('Shiny booster probabilities', () => {
    it('should calculate correct probabilities for shiny boosters', () => {
      const boosterCards: PokemonCardModel[] = [
        createCard(Rarity.TWO_DIAMONDS),
        createCard(Rarity.THREE_DIAMONDS),
        createCard(Rarity.FOUR_DIAMONDS),
        createCard(Rarity.ONE_STAR),
        createCard(Rarity.TWO_STARS),
        createCard(Rarity.THREE_STARS),
        createCard(Rarity.ONE_SHINY),
        createCard(Rarity.TWO_SHINY),
        createCard(Rarity.CROWN),
      ];

      const missingCards = [...boosterCards];

      const probability = service.calculateNewCardProbability(
        boosterCards,
        missingCards,
        BoosterProbabilitiesType.FIVE_CARDS,
      );

      expect(probability).toBeCloseTo(1.0, 5);
    });

    it('should calculate combined probability (including god pack) when shiny and all god pack cards are missing', () => {
      const boosterCards: PokemonCardModel[] = [
        createCard(Rarity.ONE_STAR),
        createCard(Rarity.TWO_STARS),
        createCard(Rarity.THREE_STARS),
        createCard(Rarity.ONE_SHINY),
        createCard(Rarity.TWO_SHINY),
        createCard(Rarity.CROWN),
      ];

      const missingCards = [...boosterCards];

      const probability = service.calculateNewCardProbability(
        boosterCards,
        missingCards,
        BoosterProbabilitiesType.FIVE_CARDS,
      );

      expect(probability).toBeGreaterThan(0.2);
    });
  });

  describe('God pack contribution', () => {
    it('restricts the god pack contribution to the assigned booster', () => {
      const crown = { ...createCard(Rarity.CROWN), godPackBoosterId: 3 };
      const chance = (boosterId: number) =>
        service.calculateNewCardProbability(
          [crown],
          [crown],
          BoosterProbabilitiesType.FIVE_CARDS,
          boosterId,
        );
      expect(chance(3) - chance(4)).toBeCloseTo(0.0005, 10);
    });
    it('should include god pack probability when god pack cards are missing', () => {
      const boosterCards: PokemonCardModel[] = [
        createCard(Rarity.ONE_STAR),
        createCard(Rarity.CROWN),
      ];
      const missingCards = [createCard(Rarity.CROWN)];

      const probability = service.calculateNewCardProbability(
        boosterCards,
        missingCards,
        BoosterProbabilitiesType.FIVE_CARDS,
      );

      const normal = 1 - (1 - 0.0004) * (1 - 0.0016);
      const god = 1 - 0.5 ** 5;
      expect(probability).toBeCloseTo(0.9995 * normal + 0.0005 * god, 10);
    });
  });

  describe('Edge cases', () => {
    it('should return 0 when there are no booster cards', () => {
      const probability = service.calculateNewCardProbability(
        [],
        [],
        BoosterProbabilitiesType.FIVE_CARDS_WITHOUT_SHINY,
      );

      expect(probability).toBe(0);
    });

    it('should return 0 when there are no missing cards', () => {
      const boosterCards: PokemonCardModel[] = [
        createCard(Rarity.TWO_DIAMONDS),
        createCard(Rarity.THREE_DIAMONDS),
      ];

      const probability = service.calculateNewCardProbability(
        boosterCards,
        [],
        BoosterProbabilitiesType.FIVE_CARDS_WITHOUT_SHINY,
      );

      expect(probability).toBe(0);
    });

    it('should handle mixed booster types correctly', () => {
      const boosterCards: PokemonCardModel[] = [
        createCard(Rarity.TWO_DIAMONDS),
        createCard(Rarity.ONE_SHINY),
      ];

      const missingCards = [...boosterCards];

      const normalProbability = service.calculateNewCardProbability(
        boosterCards,
        missingCards,
        BoosterProbabilitiesType.FIVE_CARDS_WITHOUT_SHINY,
      );

      const shinyProbability = service.calculateNewCardProbability(
        boosterCards,
        missingCards,
        BoosterProbabilitiesType.FIVE_CARDS,
      );

      expect(normalProbability).not.toBe(shinyProbability);
    });
  });

  describe('calculateNewCardProbability', () => {
    it('should return 0 when no cards are missing', () => {
      const boosterCards = createTestCards();
      const missingCards: PokemonCardModel[] = [];

      const probability = service.calculateNewCardProbability(
        boosterCards,
        missingCards,
        BoosterProbabilitiesType.FIVE_CARDS_WITHOUT_SHINY,
      );

      expect(probability).toBe(0);
    });

    it('should return 1 when all cards are missing and there are cards of every rarity', () => {
      const boosterCards = createTestCards();
      const missingCards = [...boosterCards];

      const probability = service.calculateNewCardProbability(
        boosterCards,
        missingCards,
        BoosterProbabilitiesType.FIVE_CARDS_WITHOUT_SHINY,
      );

      expect(probability).toBeGreaterThan(0.99);
    });

    it('should handle missing only ONE_DIAMOND cards', () => {
      const boosterCards = createTestCards();
      const missingCards = boosterCards.filter((card) => card.rarity === Rarity.ONE_DIAMOND);

      const probability = service.calculateNewCardProbability(
        boosterCards,
        missingCards,
        BoosterProbabilitiesType.FIVE_CARDS_WITHOUT_SHINY,
      );

      expect(probability).toBeGreaterThan(0.9);
    });

    it('should handle missing only god pack cards', () => {
      const boosterCards = createTestCards();
      const fiveCardsWithoutShinyStrategy = new FiveCardsWithoutShinyStrategy();
      const missingCards = boosterCards.filter(
        (card) =>
          card.rarity !== null && fiveCardsWithoutShinyStrategy.godPackRarities.has(card.rarity),
      );

      const probability = service.calculateNewCardProbability(
        boosterCards,
        missingCards,
        BoosterProbabilitiesType.FIVE_CARDS_WITHOUT_SHINY,
      );

      expect(probability).toBeGreaterThan(0.0005);
      expect(probability).toBeLessThan(0.2);
    });

    it('should handle missing shiny cards', () => {
      const boosterCards = createTestCards();
      const missingCards = boosterCards.filter(
        (card) => card.rarity === Rarity.ONE_SHINY || card.rarity === Rarity.TWO_SHINY,
      );

      const probability = service.calculateNewCardProbability(
        boosterCards,
        missingCards,
        BoosterProbabilitiesType.FIVE_CARDS,
      );

      expect(probability).toBeGreaterThan(0);
    });

    it('should handle empty booster', () => {
      const boosterCards: PokemonCardModel[] = [];
      const missingCards: PokemonCardModel[] = [];

      const probability = service.calculateNewCardProbability(
        boosterCards,
        missingCards,
        BoosterProbabilitiesType.FIVE_CARDS_WITHOUT_SHINY,
      );

      expect(probability).toBe(0);
    });
  });

  describe('calculateNewDiamondCardProbability', () => {
    it('should handle missing only diamond cards', () => {
      const boosterCards = createTestCards();
      const missingCards = boosterCards.filter(
        (card) =>
          card.rarity === Rarity.ONE_DIAMOND ||
          card.rarity === Rarity.TWO_DIAMONDS ||
          card.rarity === Rarity.THREE_DIAMONDS ||
          card.rarity === Rarity.FOUR_DIAMONDS,
      );

      const probability = service.calculateNewDiamondCardProbability(
        boosterCards,
        missingCards,
        BoosterProbabilitiesType.FIVE_CARDS_WITHOUT_SHINY,
      );

      expect(probability).toBeGreaterThan(0.9);
    });

    it('should return 0 for diamond probability when no diamond cards are missing', () => {
      const boosterCards = createTestCards();
      const missingCards = boosterCards.filter(
        (card) =>
          card.rarity === Rarity.ONE_STAR ||
          card.rarity === Rarity.TWO_STARS ||
          card.rarity === Rarity.THREE_STARS ||
          card.rarity === Rarity.CROWN,
      );

      const probability = service.calculateNewDiamondCardProbability(
        boosterCards,
        missingCards,
        BoosterProbabilitiesType.FIVE_CARDS_WITHOUT_SHINY,
      );

      expect(probability).toBe(0);
    });

    it('should handle empty booster for diamond probability', () => {
      const boosterCards: PokemonCardModel[] = [];
      const missingCards: PokemonCardModel[] = [];

      const probability = service.calculateNewDiamondCardProbability(
        boosterCards,
        missingCards,
        BoosterProbabilitiesType.FIVE_CARDS_WITHOUT_SHINY,
      );

      expect(probability).toBe(0);
    });
  });

  describe('calculateNewTradableCardProbability', () => {
    it('should return 0 when no cards are missing', () => {
      const boosterCards = [
        {
          id: 1,
          name: 'Test Card ONE_DIAMOND',
          setId: 1,
          number: 1,
          rarity: Rarity.ONE_DIAMOND,
          isSixPackOnly: false,
          godPackBoosterId: null,
        },
        {
          id: 2,
          name: 'Test Card ONE_STAR',
          setId: 1,
          number: 2,
          rarity: Rarity.ONE_STAR,
          isSixPackOnly: false,
          godPackBoosterId: null,
        },
      ];
      const missingCards: PokemonCardModel[] = [];

      const probability = service.calculateNewTradableCardProbability(
        boosterCards,
        missingCards,
        BoosterProbabilitiesType.FIVE_CARDS_WITHOUT_SHINY,
      );

      expect(probability).toBe(0.0);
    });

    it('should return 0 when no tradable cards are missing', () => {
      const boosterCards = [
        {
          id: 1,
          name: 'Test Card ONE_DIAMOND',
          setId: 1,
          number: 1,
          rarity: Rarity.ONE_DIAMOND,
          isSixPackOnly: false,
          godPackBoosterId: null,
        },
        {
          id: 2,
          name: 'Test Card ONE_STAR',
          setId: 1,
          number: 2,
          rarity: Rarity.ONE_STAR,
          isSixPackOnly: false,
          godPackBoosterId: null,
        },
      ];
      const missingCards = [
        {
          id: 3,
          name: 'Test Card TWO_STARS',
          setId: 1,
          number: 3,
          rarity: Rarity.TWO_STARS,
          isSixPackOnly: false,
          godPackBoosterId: null,
        },
        {
          id: 4,
          name: 'Test Card THREE_STARS',
          setId: 1,
          number: 4,
          rarity: Rarity.THREE_STARS,
          isSixPackOnly: false,
          godPackBoosterId: null,
        },
      ];

      const probability = service.calculateNewTradableCardProbability(
        boosterCards,
        missingCards,
        BoosterProbabilitiesType.FIVE_CARDS_WITHOUT_SHINY,
      );

      expect(probability).toBe(0.0);
    });

    it('should calculate probability for missing tradable cards', () => {
      const boosterCards = [
        {
          id: 1,
          name: 'Test Card ONE_DIAMOND',
          setId: 1,
          number: 1,
          rarity: Rarity.ONE_DIAMOND,
          isSixPackOnly: false,
          godPackBoosterId: null,
        },
        {
          id: 2,
          name: 'Test Card TWO_DIAMONDS',
          setId: 1,
          number: 2,
          rarity: Rarity.TWO_DIAMONDS,
          isSixPackOnly: false,
          godPackBoosterId: null,
        },
        {
          id: 3,
          name: 'Test Card ONE_STAR',
          setId: 1,
          number: 3,
          rarity: Rarity.ONE_STAR,
          isSixPackOnly: false,
          godPackBoosterId: null,
        },
        {
          id: 4,
          name: 'Test Card TWO_STARS',
          setId: 1,
          number: 4,
          rarity: Rarity.TWO_STARS,
          isSixPackOnly: false,
          godPackBoosterId: null,
        },
        {
          id: 5,
          name: 'Test Card ONE_DIAMOND',
          setId: 1,
          number: 5,
          rarity: Rarity.ONE_DIAMOND,
          isSixPackOnly: false,
          godPackBoosterId: null,
        },
      ];
      const missingCards = [
        {
          id: 6,
          name: 'Test Card ONE_DIAMOND',
          setId: 1,
          number: 6,
          rarity: Rarity.ONE_DIAMOND,
          isSixPackOnly: false,
          godPackBoosterId: null,
        },
        {
          id: 7,
          name: 'Test Card ONE_STAR',
          setId: 1,
          number: 7,
          rarity: Rarity.ONE_STAR,
          isSixPackOnly: false,
          godPackBoosterId: null,
        },
      ];

      const probability = service.calculateNewTradableCardProbability(
        boosterCards,
        missingCards,
        BoosterProbabilitiesType.FIVE_CARDS_WITHOUT_SHINY,
      );

      expect(probability).toBeGreaterThan(0.0);
      expect(probability).toBeLessThan(1.0);
    });

    it('should consider both normal and god packs', () => {
      const boosterCards = [
        {
          id: 1,
          name: 'Test Card ONE_DIAMOND',
          setId: 1,
          number: 1,
          rarity: Rarity.ONE_DIAMOND,
          isSixPackOnly: false,
          godPackBoosterId: null,
        },
        {
          id: 2,
          name: 'Test Card ONE_STAR',
          setId: 1,
          number: 2,
          rarity: Rarity.ONE_STAR,
          isSixPackOnly: false,
          godPackBoosterId: null,
        },
      ];
      const missingCards = [
        {
          id: 3,
          name: 'Test Card ONE_DIAMOND',
          setId: 1,
          number: 3,
          rarity: Rarity.ONE_DIAMOND,
          isSixPackOnly: false,
          godPackBoosterId: null,
        },
        {
          id: 4,
          name: 'Test Card ONE_STAR',
          setId: 1,
          number: 4,
          rarity: Rarity.ONE_STAR,
          isSixPackOnly: false,
          godPackBoosterId: null,
        },
      ];

      const probability = service.calculateNewTradableCardProbability(
        boosterCards,
        missingCards,
        BoosterProbabilitiesType.FIVE_CARDS_WITHOUT_SHINY,
      );

      expect(probability).toBeGreaterThan(0.9995);
    });
  });

  describe('Six-pack support', () => {
    function sixOnlyCard(id: number, rarity: Rarity): PokemonCardWithRelations {
      return {
        id,
        name: `SixOnly ${id}`,
        setId: 1,
        number: id,
        rarity,
        isSixPackOnly: true,
        godPackBoosterId: null,
        boosters: [],
        ownership: [],
        set: { id: 1, key: 'TEST', name: 'Test Set' },
      };
    }

    it('excludes isSixPackOnly from slots 1–5 and god packs; six-pack only contributes when only six-only cards are missing', () => {
      const boosterCards: PokemonCardModel[] = [
        createCard(Rarity.ONE_DIAMOND),
        createCard(Rarity.TWO_DIAMONDS),
        createCard(Rarity.THREE_DIAMONDS),
        createCard(Rarity.ONE_STAR),
        sixOnlyCard(1001, Rarity.ONE_STAR),
        sixOnlyCard(1002, Rarity.THREE_DIAMONDS),
      ];

      const missingCards: PokemonCardModel[] = [
        sixOnlyCard(1001, Rarity.ONE_STAR),
        sixOnlyCard(1002, Rarity.THREE_DIAMONDS),
      ];

      const p = service.calculateNewCardProbability(
        boosterCards,
        missingCards,
        BoosterProbabilitiesType.BABY_AS_POTENTIAL_SIXTH_CARD,
      );

      expect(p).toBeCloseTo(0.0833, 3);
    });

    it('slot-6 rarity distribution uses uniform split within same rarity', () => {
      const boosterCards: PokemonCardModel[] = [
        createCard(Rarity.ONE_DIAMOND),
        sixOnlyCard(2001, Rarity.THREE_DIAMONDS),
        sixOnlyCard(2002, Rarity.THREE_DIAMONDS),
        sixOnlyCard(2003, Rarity.THREE_DIAMONDS),
      ];

      const missingCards: PokemonCardModel[] = [sixOnlyCard(2001, Rarity.THREE_DIAMONDS)];

      const p = service.calculateNewCardProbability(
        boosterCards,
        missingCards,
        BoosterProbabilitiesType.BABY_AS_POTENTIAL_SIXTH_CARD,
      );

      const expectedPSixth = 0.871 * (1 / 3);
      const expected = 0.0833 * expectedPSixth;
      expect(p).toBeCloseTo(expected, 4);
    });

    it('Ho-oh example: 1★ Magby and three 3◆ cards missing → six-pack branch equals weight', () => {
      const boosterCards: PokemonCardModel[] = [
        createCard(Rarity.ONE_DIAMOND),
        sixOnlyCard(3001, Rarity.ONE_STAR),
        sixOnlyCard(3002, Rarity.THREE_DIAMONDS),
        sixOnlyCard(3003, Rarity.THREE_DIAMONDS),
        sixOnlyCard(3004, Rarity.THREE_DIAMONDS),
      ];
      const missingCards: PokemonCardModel[] = [
        sixOnlyCard(3001, Rarity.ONE_STAR),
        sixOnlyCard(3002, Rarity.THREE_DIAMONDS),
        sixOnlyCard(3003, Rarity.THREE_DIAMONDS),
        sixOnlyCard(3004, Rarity.THREE_DIAMONDS),
      ];

      const p = service.calculateNewCardProbability(
        boosterCards,
        missingCards,
        BoosterProbabilitiesType.BABY_AS_POTENTIAL_SIXTH_CARD,
      );

      expect(p).toBeCloseTo(0.0833, 3);
    });

    it('excludes sixPackOnly from slots 1–5: only 3◆ six-only missing → normal and god contribute 0', () => {
      const boosterCards: PokemonCardModel[] = [
        createCard(Rarity.ONE_DIAMOND),
        sixOnlyCard(4001, Rarity.THREE_DIAMONDS),
      ];
      const missingCards: PokemonCardModel[] = [sixOnlyCard(4001, Rarity.THREE_DIAMONDS)];

      const p = service.calculateNewCardProbability(
        boosterCards,
        missingCards,
        BoosterProbabilitiesType.BABY_AS_POTENTIAL_SIXTH_CARD,
      );

      const expected = 0.0833 * 0.871;
      expect(p).toBeCloseTo(expected, 4);
    });

    it('excludes sixPackOnly from god packs: only 1★ six-only missing → no god contribution', () => {
      const boosterCards: PokemonCardModel[] = [
        createCard(Rarity.ONE_DIAMOND),
        sixOnlyCard(5001, Rarity.ONE_STAR),
      ];
      const missingCards: PokemonCardModel[] = [sixOnlyCard(5001, Rarity.ONE_STAR)];

      const p = service.calculateNewCardProbability(
        boosterCards,
        missingCards,
        BoosterProbabilitiesType.BABY_AS_POTENTIAL_SIXTH_CARD,
      );

      const expected = 0.0833 * 0.129;
      expect(p).toBeCloseTo(expected, 4);
    });
  });

  describe('Four-card pack probabilities (FOUR_CARDS_WITH_GUARANTEED_EX)', () => {
    it('should handle four-card packs with foil rarities', () => {
      const cards = createTestCardsWithFoilRarities();
      const missingCards = cards.filter(
        (c) => c.rarity === Rarity.ONE_DIAMOND_FOIL || c.rarity === Rarity.THREE_DIAMONDS_FOIL,
      );

      const probability = service.calculateNewCardProbability(
        cards,
        missingCards,
        BoosterProbabilitiesType.FOUR_CARDS_WITH_GUARANTEED_EX,
      );

      expect(probability).toBeGreaterThan(0);
      expect(probability).toBeLessThanOrEqual(1);
    });

    it('should return 0 when no cards are missing in four-card packs', () => {
      const cards = createTestCardsWithFoilRarities();
      const missingCards: PokemonCardWithRelations[] = [];

      const probability = service.calculateNewCardProbability(
        cards,
        missingCards,
        BoosterProbabilitiesType.FOUR_CARDS_WITH_GUARANTEED_EX,
      );

      expect(probability).toBe(0);
    });

    it('should calculate diamond card probabilities for four-card packs', () => {
      const cards = createTestCardsWithFoilRarities();
      const missingCards = cards.filter(
        (c) =>
          c.rarity === Rarity.ONE_DIAMOND ||
          c.rarity === Rarity.ONE_DIAMOND_FOIL ||
          c.rarity === Rarity.FOUR_DIAMONDS,
      );

      const probability = service.calculateNewDiamondCardProbability(
        cards,
        missingCards,
        BoosterProbabilitiesType.FOUR_CARDS_WITH_GUARANTEED_EX,
      );

      expect(probability).toBeGreaterThan(0);
      expect(probability).toBeLessThanOrEqual(1);
    });

    it('should calculate tradable card probabilities for four-card packs', () => {
      const cards = createTestCardsWithFoilRarities();
      const missingCards = cards.filter(
        (c) => c.rarity === Rarity.ONE_DIAMOND_FOIL || c.rarity === Rarity.ONE_STAR,
      );

      const probability = service.calculateNewTradableCardProbability(
        cards,
        missingCards,
        BoosterProbabilitiesType.FOUR_CARDS_WITH_GUARANTEED_EX,
      );

      expect(probability).toBeGreaterThan(0);
      expect(probability).toBeLessThanOrEqual(1);
    });

    it('should include god pack rarities in four-card god packs', () => {
      const cards = createTestCardsWithFoilRarities();

      const missingCards = cards.filter((c) => c.rarity === Rarity.ONE_STAR);

      const probability = service.calculateNewCardProbability(
        cards,
        missingCards,
        BoosterProbabilitiesType.FOUR_CARDS_WITH_GUARANTEED_EX,
      );

      expect(probability).toBeGreaterThan(0);
      expect(probability).toBeLessThanOrEqual(1);
    });

    it('should use 2-way weighting for four-card packs (normal + god)', () => {
      const cards = createTestCardsWithFoilRarities();

      const godPackOnlyMissingCards = cards.filter(
        (c) => c.rarity === Rarity.ONE_STAR || c.rarity === Rarity.CROWN,
      );

      const normalPackOnlyMissingCards = cards.filter(
        (c) => c.rarity === Rarity.ONE_DIAMOND || c.rarity === Rarity.ONE_DIAMOND_FOIL,
      );

      const godPackProbability = service.calculateNewCardProbability(
        cards,
        godPackOnlyMissingCards,
        BoosterProbabilitiesType.FOUR_CARDS_WITH_GUARANTEED_EX,
      );

      const normalPackProbability = service.calculateNewCardProbability(
        cards,
        normalPackOnlyMissingCards,
        BoosterProbabilitiesType.FOUR_CARDS_WITH_GUARANTEED_EX,
      );

      expect(godPackProbability).toBeGreaterThan(0);
      expect(normalPackProbability).toBeGreaterThan(0);

      expect(godPackProbability).toBeLessThan(normalPackProbability);
    });

    it('should ignore isSixPackOnly flag for four-card packs', () => {
      const cards = createTestCardsWithFoilRarities();

      const regularOneStarIndex = cards.findIndex(
        (c) => c.rarity === Rarity.ONE_STAR && !c.isSixPackOnly,
      );
      if (regularOneStarIndex !== -1) {
        cards.splice(regularOneStarIndex, 1);
      }

      const sixPackOnlyCard = createTestCard(998, Rarity.ONE_STAR);
      sixPackOnlyCard.isSixPackOnly = true;
      cards.push(sixPackOnlyCard);

      const missingCards = [sixPackOnlyCard];

      const probability = service.calculateNewCardProbability(
        cards,
        missingCards,
        BoosterProbabilitiesType.FOUR_CARDS_WITH_GUARANTEED_EX,
      );

      expect(probability).toBeGreaterThan(0);
    });

    it('should allow TWO_SHINY in normal four-card flow per slot distribution', () => {
      const cards = createTestCardsWithFoilRarities();

      const missingCards = cards.filter((c) => c.rarity === Rarity.TWO_SHINY);

      const probability = service.calculateNewCardProbability(
        cards,
        missingCards,
        BoosterProbabilitiesType.FOUR_CARDS_WITH_GUARANTEED_EX,
      );

      expect(probability).toBeGreaterThan(0);
      expect(probability).toBeLessThanOrEqual(1);
    });
  });

  describe('calculateSingleCardProbability', () => {
    let probabilityRepository: PokemonTcgPocketProbabilityRepositoryFake;
    let setup: ReturnType<typeof setupRepositoryForProbabilityTests>;
    const BOOSTER_ID = 1;

    beforeEach(() => {
      probabilityRepository = new PokemonTcgPocketProbabilityRepositoryFake();
      setup = setupRepositoryForProbabilityTests(probabilityRepository);
      service = new PokemonTcgPocketProbabilityService(
        new FiveCardsWithoutShinyStrategy(),
        new FiveCardsStrategy(),
        new BabyAsPotentialSixthCardStrategy(),
        new FourCardGuaranteedExStrategy(),
        new ShinyAsPotentialSixthCardStrategy(),
        probabilityRepository as unknown as PokemonTcgPocketProbabilityRepository,
      );
    });

    it('should calculate correct probability for ONE_DIAMOND card in normal pack', async () => {
      const targetCard: PokemonCardModel = {
        id: 1,
        name: 'Test Card',
        number: 1,
        rarity: Rarity.ONE_DIAMOND,
        isSixPackOnly: false,
        setId: 1,
        godPackBoosterId: null,
      };

      setup.setCount(Rarity.ONE_DIAMOND, false, 10);
      setup.setCountIncludingSixPackOnly(Rarity.ONE_DIAMOND, 10);
      setup.setGodPackEligibleCount(0);

      const probability = await service.calculateSingleCardProbability(
        targetCard,
        BOOSTER_ID,
        BoosterProbabilitiesType.FIVE_CARDS_WITHOUT_SHINY,
      );

      expect(probability).toBeCloseTo(0.271, 3);
    });

    it('should calculate correct probability for god pack eligible card', async () => {
      const targetCard: PokemonCardModel = {
        id: 1,
        name: 'Star Card',
        number: 1,
        rarity: Rarity.ONE_STAR,
        isSixPackOnly: false,
        setId: 1,
        godPackBoosterId: null,
      };

      setup.setCount(Rarity.ONE_STAR, false, 5);
      setup.setCountIncludingSixPackOnly(Rarity.ONE_STAR, 5);
      setup.setGodPackEligibleCount(20);

      const probability = await service.calculateSingleCardProbability(
        targetCard,
        BOOSTER_ID,
        BoosterProbabilitiesType.FIVE_CARDS,
      );

      const normal = 1 - (1 - 0.02572 / 5) * (1 - 0.10288 / 5);
      const god = 1 - (19 / 20) ** 5;
      expect(probability).toBeCloseTo(0.9995 * normal + 0.0005 * god, 10);
      const restricted = await service.calculateSingleCardProbability(
        { ...targetCard, godPackBoosterId: BOOSTER_ID + 1 },
        BOOSTER_ID,
        BoosterProbabilitiesType.FIVE_CARDS,
      );
      expect(restricted).toBeCloseTo(0.9995 * normal, 10);
    });

    it('should calculate higher probability when god packs are considered vs normal only', async () => {
      const targetCard: PokemonCardModel = {
        id: 1,
        name: 'Star Card',
        number: 1,
        rarity: Rarity.ONE_STAR,
        isSixPackOnly: false,
        setId: 1,
        godPackBoosterId: null,
      };

      setup.setCount(Rarity.ONE_STAR, false, 5);
      setup.setCountIncludingSixPackOnly(Rarity.ONE_STAR, 5);
      setup.setGodPackEligibleCount(20);
      const probabilityWithGodPacks = await service.calculateSingleCardProbability(
        targetCard,
        BOOSTER_ID,
        BoosterProbabilitiesType.FIVE_CARDS,
      );

      setup.setGodPackEligibleCount(0);
      const probabilityWithoutGodPacks = await service.calculateSingleCardProbability(
        targetCard,
        BOOSTER_ID,
        BoosterProbabilitiesType.FIVE_CARDS,
      );

      expect(probabilityWithGodPacks).toBeGreaterThan(probabilityWithoutGodPacks);
      expect(probabilityWithoutGodPacks).toBeCloseTo(0.0256, 4);
    });

    it('should handle isSixPackOnly cards correctly', async () => {
      const targetCard: PokemonCardModel = {
        id: 1,
        name: 'Six Pack Card',
        number: 1,
        rarity: Rarity.ONE_STAR,
        isSixPackOnly: true,
        setId: 1,
        godPackBoosterId: null,
      };

      setup.setCount(Rarity.ONE_STAR, true, 3);
      setup.setGodPackEligibleCount(0);

      const probability = await service.calculateSingleCardProbability(
        targetCard,
        BOOSTER_ID,
        BoosterProbabilitiesType.BABY_AS_POTENTIAL_SIXTH_CARD,
      );

      expect(probability).toBeCloseTo(0.00358, 5);
    });

    it('should handle FOUR_CARDS_WITH_GUARANTEED_EX correctly', async () => {
      const targetCard: PokemonCardModel = {
        id: 1,
        name: 'EX Card',
        number: 1,
        rarity: Rarity.FOUR_DIAMONDS,
        isSixPackOnly: false,
        setId: 1,
        godPackBoosterId: null,
      };

      setup.setCount(Rarity.FOUR_DIAMONDS, false, 5);
      setup.setCountIncludingSixPackOnly(Rarity.FOUR_DIAMONDS, 5);
      setup.setGodPackEligibleCount(0);

      const probability = await service.calculateSingleCardProbability(
        targetCard,
        BOOSTER_ID,
        BoosterProbabilitiesType.FOUR_CARDS_WITH_GUARANTEED_EX,
      );

      expect(probability).toBeCloseTo(0.2, 3);
    });

    it('should return 0 for cards with no eligible counts', async () => {
      const targetCard: PokemonCardModel = {
        id: 1,
        name: 'Missing Card',
        number: 1,
        rarity: Rarity.ONE_DIAMOND,
        isSixPackOnly: false,
        setId: 1,
        godPackBoosterId: null,
      };

      setup.setCount(Rarity.ONE_DIAMOND, false, 0);
      setup.setCountIncludingSixPackOnly(Rarity.ONE_DIAMOND, 0);
      setup.setGodPackEligibleCount(0);

      const probability = await service.calculateSingleCardProbability(
        targetCard,
        BOOSTER_ID,
        BoosterProbabilitiesType.FIVE_CARDS_WITHOUT_SHINY,
      );

      expect(probability).toBe(0);
    });

    it('should ignore isSixPackOnly flag for strategies without sixthCardFilterMode', async () => {
      const targetCard: PokemonCardModel = {
        id: 1,
        name: 'Six Pack Card',
        number: 1,
        rarity: Rarity.ONE_DIAMOND,
        isSixPackOnly: true,
        setId: 1,
        godPackBoosterId: null,
      };

      setup.setCount(Rarity.ONE_DIAMOND, false, 10);
      setup.setCountIncludingSixPackOnly(Rarity.ONE_DIAMOND, 10);
      setup.setGodPackEligibleCount(0);

      const probability = await service.calculateSingleCardProbability(
        targetCard,
        BOOSTER_ID,
        BoosterProbabilitiesType.FIVE_CARDS_WITHOUT_SHINY,
      );

      expect(probability).toBeGreaterThan(0);
    });
  });

  describe('sixthCardFilterMode behavior', () => {
    describe('flag-based filtering (BabyAsPotentialSixthCardStrategy)', () => {
      it('should exclude isSixPackOnly cards from normal pack slots 1-5', async () => {
        const testProbabilityRepository = new PokemonTcgPocketProbabilityRepositoryFake();
        const testSetup = setupRepositoryForProbabilityTests(testProbabilityRepository);
        const TEST_BOOSTER_ID = 1;
        const testService = new PokemonTcgPocketProbabilityService(
          new FiveCardsWithoutShinyStrategy(),
          new FiveCardsStrategy(),
          new BabyAsPotentialSixthCardStrategy(),
          new FourCardGuaranteedExStrategy(),
          new ShinyAsPotentialSixthCardStrategy(),
          testProbabilityRepository as unknown as PokemonTcgPocketProbabilityRepository,
        );
        const targetCard: PokemonCardModel = {
          id: 1,
          name: 'Test Card',
          number: 1,
          rarity: Rarity.ONE_DIAMOND,
          isSixPackOnly: true,
          setId: 1,
          godPackBoosterId: null,
        };

        testSetup.setCount(Rarity.ONE_DIAMOND, false, 10);
        testSetup.setCount(Rarity.ONE_DIAMOND, true, 5);
        testSetup.setGodPackEligibleCount(0);

        const probability = await testService.calculateSingleCardProbability(
          targetCard,
          TEST_BOOSTER_ID,
          BoosterProbabilitiesType.BABY_AS_POTENTIAL_SIXTH_CARD,
        );

        expect(probability).toBe(0);
      });

      it('should exclude isSixPackOnly cards from god packs', async () => {
        const testProbabilityRepository = new PokemonTcgPocketProbabilityRepositoryFake();
        const testSetup = setupRepositoryForProbabilityTests(testProbabilityRepository);
        const TEST_BOOSTER_ID = 1;
        const testService = new PokemonTcgPocketProbabilityService(
          new FiveCardsWithoutShinyStrategy(),
          new FiveCardsStrategy(),
          new BabyAsPotentialSixthCardStrategy(),
          new FourCardGuaranteedExStrategy(),
          new ShinyAsPotentialSixthCardStrategy(),
          testProbabilityRepository as unknown as PokemonTcgPocketProbabilityRepository,
        );
        const targetCard: PokemonCardModel = {
          id: 1,
          name: 'Test Card',
          number: 1,
          rarity: Rarity.TWO_STARS,
          isSixPackOnly: true,
          setId: 1,
          godPackBoosterId: null,
        };

        testSetup.setCount(Rarity.TWO_STARS, false, 10);
        testSetup.setCount(Rarity.TWO_STARS, true, 5);
        testSetup.setGodPackEligibleCount(10);

        const probability = await testService.calculateSingleCardProbability(
          targetCard,
          TEST_BOOSTER_ID,
          BoosterProbabilitiesType.BABY_AS_POTENTIAL_SIXTH_CARD,
        );

        expect(probability).toBe(0);
      });

      it('should include regular cards (not isSixPackOnly) in normal pack slots 1-5', async () => {
        const testProbabilityRepository = new PokemonTcgPocketProbabilityRepositoryFake();
        const testSetup = setupRepositoryForProbabilityTests(testProbabilityRepository);
        const TEST_BOOSTER_ID = 1;
        const testService = new PokemonTcgPocketProbabilityService(
          new FiveCardsWithoutShinyStrategy(),
          new FiveCardsStrategy(),
          new BabyAsPotentialSixthCardStrategy(),
          new FourCardGuaranteedExStrategy(),
          new ShinyAsPotentialSixthCardStrategy(),
          testProbabilityRepository as unknown as PokemonTcgPocketProbabilityRepository,
        );
        const targetCard: PokemonCardModel = {
          id: 1,
          name: 'Test Card',
          number: 1,
          rarity: Rarity.ONE_DIAMOND,
          isSixPackOnly: false,
          setId: 1,
          godPackBoosterId: null,
        };

        testSetup.setCount(Rarity.ONE_DIAMOND, false, 10);
        testSetup.setCount(Rarity.ONE_DIAMOND, true, 5);
        testSetup.setGodPackEligibleCount(0);

        const probability = await testService.calculateSingleCardProbability(
          targetCard,
          TEST_BOOSTER_ID,
          BoosterProbabilitiesType.BABY_AS_POTENTIAL_SIXTH_CARD,
        );

        expect(probability).toBeGreaterThan(0);
      });
    });

    describe('rarity-based filtering (ShinyAsPotentialSixthCardStrategy)', () => {
      it('should include isSixPackOnly cards in normal pack slots 1-5', async () => {
        const testProbabilityRepository = new PokemonTcgPocketProbabilityRepositoryFake();
        const testSetup = setupRepositoryForProbabilityTests(testProbabilityRepository);
        const TEST_BOOSTER_ID = 1;
        const targetCard: PokemonCardModel = {
          id: 1,
          name: 'Test Card',
          number: 1,
          rarity: Rarity.ONE_DIAMOND,
          isSixPackOnly: true,
          setId: 1,
          godPackBoosterId: null,
        };

        testSetup.setCount(Rarity.ONE_DIAMOND, false, 10);
        testSetup.setCount(Rarity.ONE_DIAMOND, true, 5);
        testSetup.setCountIncludingSixPackOnly(Rarity.ONE_DIAMOND, 15);
        testSetup.setGodPackEligibleCount(0);

        const testService = new PokemonTcgPocketProbabilityService(
          new FiveCardsWithoutShinyStrategy(),
          new FiveCardsStrategy(),
          new BabyAsPotentialSixthCardStrategy(),
          new FourCardGuaranteedExStrategy(),
          new ShinyAsPotentialSixthCardStrategy(),
          testProbabilityRepository as unknown as PokemonTcgPocketProbabilityRepository,
        );
        const probability = await testService.calculateSingleCardProbability(
          targetCard,
          TEST_BOOSTER_ID,
          BoosterProbabilitiesType.SHINY_AS_POTENTIAL_SIXTH_CARD,
        );

        expect(probability).toBeGreaterThan(0);
      });

      it('should include isSixPackOnly cards in god packs', async () => {
        const testProbabilityRepository = new PokemonTcgPocketProbabilityRepositoryFake();
        const testSetup = setupRepositoryForProbabilityTests(testProbabilityRepository);
        const TEST_BOOSTER_ID = 1;
        const targetCard: PokemonCardModel = {
          id: 1,
          name: 'Test Card',
          number: 1,
          rarity: Rarity.ONE_STAR,
          isSixPackOnly: true,
          setId: 1,
          godPackBoosterId: null,
        };

        testSetup.setCount(Rarity.ONE_STAR, false, 10);
        testSetup.setCount(Rarity.ONE_STAR, true, 5);
        testSetup.setGodPackEligibleCount(15);

        const testService = new PokemonTcgPocketProbabilityService(
          new FiveCardsWithoutShinyStrategy(),
          new FiveCardsStrategy(),
          new BabyAsPotentialSixthCardStrategy(),
          new FourCardGuaranteedExStrategy(),
          new ShinyAsPotentialSixthCardStrategy(),
          testProbabilityRepository as unknown as PokemonTcgPocketProbabilityRepository,
        );
        const probability = await testService.calculateSingleCardProbability(
          targetCard,
          TEST_BOOSTER_ID,
          BoosterProbabilitiesType.SHINY_AS_POTENTIAL_SIXTH_CARD,
        );

        expect(probability).toBeGreaterThan(0);
      });

      it('should calculate probability correctly when mixing regular and isSixPackOnly cards', async () => {
        const testProbabilityRepository = new PokemonTcgPocketProbabilityRepositoryFake();
        const testSetup = setupRepositoryForProbabilityTests(testProbabilityRepository);
        const TEST_BOOSTER_ID = 1;
        const regularCard: PokemonCardModel = {
          id: 1,
          name: 'Regular Card',
          number: 1,
          rarity: Rarity.ONE_DIAMOND,
          isSixPackOnly: false,
          setId: 1,
          godPackBoosterId: null,
        };
        const sixPackOnlyCard: PokemonCardModel = {
          id: 2,
          name: 'Six Pack Only Card',
          number: 2,
          rarity: Rarity.ONE_DIAMOND,
          isSixPackOnly: true,
          setId: 1,
          godPackBoosterId: null,
        };

        testSetup.setCount(Rarity.ONE_DIAMOND, false, 10);
        testSetup.setCount(Rarity.ONE_DIAMOND, true, 5);
        testSetup.setCountIncludingSixPackOnly(Rarity.ONE_DIAMOND, 15);
        testSetup.setGodPackEligibleCount(0);

        const testService = new PokemonTcgPocketProbabilityService(
          new FiveCardsWithoutShinyStrategy(),
          new FiveCardsStrategy(),
          new BabyAsPotentialSixthCardStrategy(),
          new FourCardGuaranteedExStrategy(),
          new ShinyAsPotentialSixthCardStrategy(),
          testProbabilityRepository as unknown as PokemonTcgPocketProbabilityRepository,
        );
        const regularProbability = await testService.calculateSingleCardProbability(
          regularCard,
          TEST_BOOSTER_ID,
          BoosterProbabilitiesType.SHINY_AS_POTENTIAL_SIXTH_CARD,
        );

        const sixPackOnlyProbability = await testService.calculateSingleCardProbability(
          sixPackOnlyCard,
          TEST_BOOSTER_ID,
          BoosterProbabilitiesType.SHINY_AS_POTENTIAL_SIXTH_CARD,
        );

        expect(regularProbability).toBeGreaterThan(0);
        expect(sixPackOnlyProbability).toBeGreaterThan(0);
        expect(regularProbability).toBeCloseTo(sixPackOnlyProbability, 10);
      });
    });

    describe('undefined sixthCardFilterMode (strategies without sixth card)', () => {
      it('should ignore isSixPackOnly flag for four-card packs', async () => {
        const testProbabilityRepository = new PokemonTcgPocketProbabilityRepositoryFake();
        const testSetup = setupRepositoryForProbabilityTests(testProbabilityRepository);
        const TEST_BOOSTER_ID = 1;
        const targetCard: PokemonCardModel = {
          id: 1,
          name: 'Test Card',
          number: 1,
          rarity: Rarity.ONE_STAR,
          isSixPackOnly: true,
          setId: 1,
          godPackBoosterId: null,
        };

        testSetup.setCount(Rarity.ONE_STAR, false, 10);
        testSetup.setCount(Rarity.ONE_STAR, true, 5);
        testSetup.setCountIncludingSixPackOnly(Rarity.ONE_STAR, 15);
        testSetup.setGodPackEligibleCount(15);

        const testService = new PokemonTcgPocketProbabilityService(
          new FiveCardsWithoutShinyStrategy(),
          new FiveCardsStrategy(),
          new BabyAsPotentialSixthCardStrategy(),
          new FourCardGuaranteedExStrategy(),
          new ShinyAsPotentialSixthCardStrategy(),
          testProbabilityRepository as unknown as PokemonTcgPocketProbabilityRepository,
        );
        const probability = await testService.calculateSingleCardProbability(
          targetCard,
          TEST_BOOSTER_ID,
          BoosterProbabilitiesType.FOUR_CARDS_WITH_GUARANTEED_EX,
        );

        expect(probability).toBeGreaterThan(0);
      });
    });
  });
});

function createTestCards(): PokemonCardWithRelations[] {
  const cards: PokemonCardWithRelations[] = [];
  let id = 1;

  for (const rarity of Object.values(Rarity)) {
    for (let i = 0; i < 3; i++) {
      cards.push({
        id: id++,
        name: `Test Card ${id}`,
        setId: 1,
        number: id,
        rarity,
        isSixPackOnly: false,
        godPackBoosterId: null,
        boosters: [],
        ownership: [],
        set: {
          name: 'Test Set',
          id: 1,
          key: 'TEST',
        },
      });
    }
  }

  return cards;
}

function createCard(rarity: Rarity): PokemonCardWithRelations {
  return {
    id: 0,
    name: 'Test Card',
    setId: 0,
    number: 0,
    rarity,
    isSixPackOnly: false,
    godPackBoosterId: null,
    boosters: [],
    ownership: [],
    set: {
      name: 'Test Set',
      id: 0,
      key: 'TEST',
    },
  };
}

function createTestCard(id: number, rarity: Rarity): PokemonCardWithRelations {
  return {
    id,
    name: `Test Card ${id}`,
    setId: 0,
    number: id,
    rarity,
    isSixPackOnly: false,
    godPackBoosterId: null,
    boosters: [],
    ownership: [],
    set: {
      name: 'Test Set',
      id: 0,
      key: 'TEST',
    },
  };
}

function createTestCardsWithFoilRarities(): PokemonCardWithRelations[] {
  const cards: PokemonCardWithRelations[] = [];
  let id = 1;

  cards.push(createTestCard(id++, Rarity.ONE_DIAMOND));
  cards.push(createTestCard(id++, Rarity.TWO_DIAMONDS));
  cards.push(createTestCard(id++, Rarity.THREE_DIAMONDS));
  cards.push(createTestCard(id++, Rarity.FOUR_DIAMONDS));

  cards.push(createTestCard(id++, Rarity.ONE_DIAMOND_FOIL));
  cards.push(createTestCard(id++, Rarity.TWO_DIAMONDS_FOIL));
  cards.push(createTestCard(id++, Rarity.THREE_DIAMONDS_FOIL));

  cards.push(createTestCard(id++, Rarity.ONE_STAR));
  cards.push(createTestCard(id++, Rarity.TWO_STARS));
  cards.push(createTestCard(id++, Rarity.THREE_STARS));

  cards.push(createTestCard(id++, Rarity.TWO_SHINY));

  cards.push(createTestCard(id++, Rarity.CROWN));

  return cards;
}
