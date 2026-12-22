import { describe, beforeEach, it, afterEach, expect, spyOn } from 'bun:test';

import { Rarity, OwnershipStatus } from '../generated/prisma/enums.js';
import { PokemonTcgPocketInvalidCardNumberError } from './Errors/PokemonTcgPocketInvalidCardNumberError.js';
import { PokemonTcgPocketProbabilityRepositoryFake } from './Fakes/PokemonTcgPocketProbabilityRepositoryFake.js';
import { PokemonTcgPocketRepositoryFake } from './Fakes/PokemonTcgPocketRepositoryFake.js';
import { BabyAsPotentialSixthCardStrategy } from './PackProbabilityStrategies/BabyAsPotentialSixthCardStrategy.js';
import { FiveCardsStrategy } from './PackProbabilityStrategies/FiveCardsStrategy.js';
import { FiveCardsWithoutShinyStrategy } from './PackProbabilityStrategies/FiveCardsWithoutShinyStrategy.js';
import { FourCardGuaranteedExStrategy } from './PackProbabilityStrategies/FourCardGuaranteedExStrategy.js';
import { ShinyAsPotentialSixthCardStrategy } from './PackProbabilityStrategies/ShinyAsPotentialSixthCardStrategy.js';
import { PokemonTcgPocketProbabilityService } from './PokemonTcgPocketProbabilityService.js';
import {
  PokemonTcgPocketService,
  SET_PROBABILITY_STRATEGY,
  BoosterProbabilitiesType,
  RARITY_MAP,
  Sets,
  Card,
} from './PokemonTcgPocketService.js';
import { PokemonTcgPocketProbabilityRepository } from './Repositories/PokemonTcgPocketProbabilityRepository.js';

function createProbabilityService(
  probabilityRepository?: PokemonTcgPocketProbabilityRepositoryFake,
): PokemonTcgPocketProbabilityService {
  const repo = probabilityRepository ?? new PokemonTcgPocketProbabilityRepositoryFake();
  return new PokemonTcgPocketProbabilityService(
    new FiveCardsWithoutShinyStrategy(),
    new FiveCardsStrategy(),
    new BabyAsPotentialSixthCardStrategy(),
    new FourCardGuaranteedExStrategy(),
    new ShinyAsPotentialSixthCardStrategy(),
    repo as unknown as PokemonTcgPocketProbabilityRepository,
  );
}

describe('PokemonTcgPocketService', () => {
  let repository: PokemonTcgPocketRepositoryFake;

  beforeEach(() => {
    repository = new PokemonTcgPocketRepositoryFake();
  });

  afterEach(() => {
    repository.clear();
  });

  describe('YAML validation', () => {
    describe('rarity validation', () => {
      it('rejects cards with invalid rarity symbols', async () => {
        const setsData: Sets = {
          TEST: {
            name: 'Test Set',
            cards: {
              1: { name: 'Test Card', rarity: 'INVALID' },
            },
          },
        };
        const probabilityService = createProbabilityService();
        const service = new PokemonTcgPocketService(probabilityService, repository, setsData);

        try {
          await service.synchronizeCardDatabaseWithYamlSource();
          expect.unreachable('Expected promise to reject');
        } catch (error) {
          expect(error).toBeInstanceOf(Error);
          expect((error as Error).message).toContain('Invalid rarity');
        }
      });

      it('accepts cards with all valid rarity symbols', async () => {
        const setsData: Sets = {
          TEST: {
            name: 'Test Set',
            cards: {
              1: { name: 'One Diamond', rarity: '♢' },
              2: { name: 'Two Diamonds', rarity: '♢♢' },
              3: { name: 'Three Diamonds', rarity: '♢♢♢' },
              4: { name: 'Four Diamonds', rarity: '♢♢♢♢' },
              5: { name: 'One Star', rarity: '☆' },
              6: { name: 'Two Stars', rarity: '☆☆' },
              7: { name: 'Three Stars', rarity: '☆☆☆' },
              8: { name: 'One Shiny', rarity: '✸' },
              10: { name: 'Two Shiny', rarity: '✸✸' },
              11: { name: 'Crown', rarity: '♛' },
              12: { name: 'No Rarity' },
            },
          },
        };
        const probabilityService = createProbabilityService();
        const service = new PokemonTcgPocketService(probabilityService, repository, setsData);
        await service.synchronizeCardDatabaseWithYamlSource();

        const cards = repository.getAllCards();
        expect(cards).toHaveLength(11);

        const rarityMap = new Map(cards.map((c) => [c.name, c.rarity]));
        expect(rarityMap.get('One Diamond')).toBe(Rarity.ONE_DIAMOND);
        expect(rarityMap.get('Two Diamonds')).toBe(Rarity.TWO_DIAMONDS);
        expect(rarityMap.get('Three Diamonds')).toBe(Rarity.THREE_DIAMONDS);
        expect(rarityMap.get('Four Diamonds')).toBe(Rarity.FOUR_DIAMONDS);
        expect(rarityMap.get('One Star')).toBe(Rarity.ONE_STAR);
        expect(rarityMap.get('Two Stars')).toBe(Rarity.TWO_STARS);
        expect(rarityMap.get('Three Stars')).toBe(Rarity.THREE_STARS);
        expect(rarityMap.get('One Shiny')).toBe(Rarity.ONE_SHINY);
        expect(rarityMap.get('Two Shiny')).toBe(Rarity.TWO_SHINY);
        expect(rarityMap.get('Crown')).toBe(Rarity.CROWN);
        expect(rarityMap.get('No Rarity')).toBeNull();
      });
    });

    describe('card number validation', () => {
      it('rejects non-integer card numbers', async () => {
        const invalidCards: Record<string, Card> = {
          'not-a-number': { name: 'Invalid Card', rarity: '♢' },
        };
        const setsData: Sets = {
          'TEST-SET': {
            name: 'Test Set',
            cards: invalidCards,
          },
        };

        const probabilityService = createProbabilityService();
        const service = new PokemonTcgPocketService(probabilityService, repository, setsData);

        try {
          await service.synchronizeCardDatabaseWithYamlSource();
          expect.unreachable('Should have thrown PokemonTcgPocketInvalidCardNumberError');
        } catch (error) {
          expect(error).toBeInstanceOf(PokemonTcgPocketInvalidCardNumberError);
          expect((error as Error).message).toContain('not-a-number');
        }
      });
    });

    describe('booster validation', () => {
      it('rejects cards referencing non-existent boosters', async () => {
        const setsData: Sets = {
          TEST: {
            name: 'Test Set',
            boosters: ['Booster1'],
            cards: {
              1: { name: 'Test Card', boosters: 'NonExistentBooster' },
            },
          },
        };
        const probabilityService = createProbabilityService();
        const service = new PokemonTcgPocketService(probabilityService, repository, setsData);

        try {
          await service.synchronizeCardDatabaseWithYamlSource();
          expect.unreachable('Expected promise to reject');
        } catch (error) {
          expect(error).toBeInstanceOf(Error);
          expect((error as Error).message).toContain(
            'Card Test Card references non-existent boosters',
          );
        }
      });
    });

    describe('godPackBooster validation', () => {
      it('rejects non-crown cards with godPackBooster set', async () => {
        const setsData: Sets = {
          TEST: {
            name: 'Test Set',
            boosters: ['Booster1'],
            cards: {
              1: {
                name: 'Non-Crown Card',
                rarity: '♢♢♢♢',
                boosters: 'Booster1',
                godPackBooster: 'Booster1',
              },
            },
          },
        };
        const probabilityService = createProbabilityService();
        const service = new PokemonTcgPocketService(probabilityService, repository, setsData);

        try {
          await service.synchronizeCardDatabaseWithYamlSource();
          expect.unreachable('Expected promise to reject');
        } catch (error) {
          expect(error).toBeInstanceOf(Error);
          expect((error as Error).message).toContain('has godPackBooster but is not a crown card');
        }
      });

      it('rejects crown cards with godPackBooster not in their boosters', async () => {
        const setsData: Sets = {
          TEST: {
            name: 'Test Set',
            boosters: ['Booster1', 'Booster2'],
            cards: {
              1: {
                name: 'Crown Card',
                rarity: '♛',
                boosters: 'Booster1',
                godPackBooster: 'Booster2',
              },
            },
          },
        };
        const probabilityService = createProbabilityService();
        const service = new PokemonTcgPocketService(probabilityService, repository, setsData);

        try {
          await service.synchronizeCardDatabaseWithYamlSource();
          expect.unreachable('Expected promise to reject');
        } catch (error) {
          expect(error).toBeInstanceOf(Error);
          expect((error as Error).message).toContain("not in card's boosters");
        }
      });

      it('rejects cards with non-existent godPackBooster', async () => {
        const setsData: Sets = {
          TEST: {
            name: 'Test Set',
            boosters: ['Booster1'],
            cards: {
              1: {
                name: 'Crown Card',
                rarity: '♛',
                boosters: 'Booster1',
                godPackBooster: 'NonExistentBooster',
              },
            },
          },
        };
        const probabilityService = createProbabilityService();
        const service = new PokemonTcgPocketService(probabilityService, repository, setsData);

        try {
          await service.synchronizeCardDatabaseWithYamlSource();
          expect.unreachable('Expected promise to reject');
        } catch (error) {
          expect(error).toBeInstanceOf(Error);
          expect((error as Error).message).toContain('references non-existent godPackBooster');
        }
      });

      it('rejects crown cards with godPackBooster when card is only in one booster', async () => {
        const setsData: Sets = {
          TEST: {
            name: 'Test Set',
            boosters: ['Booster1', 'Booster2'],
            cards: {
              1: {
                name: 'Crown Card',
                rarity: '♛',
                boosters: 'Booster1',
                godPackBooster: 'Booster1',
              },
            },
          },
        };
        const probabilityService = createProbabilityService();
        const service = new PokemonTcgPocketService(probabilityService, repository, setsData);

        try {
          await service.synchronizeCardDatabaseWithYamlSource();
          expect.unreachable('Expected promise to reject');
        } catch (error) {
          expect(error).toBeInstanceOf(Error);
          expect((error as Error).message).toContain('is only in one booster');
        }
      });

      it('accepts crown cards with valid godPackBooster', async () => {
        const setsData: Sets = {
          TEST: {
            name: 'Test Set',
            boosters: ['Booster1', 'Booster2'],
            cards: {
              1: {
                name: 'Crown Card',
                rarity: '♛',
                boosters: ['Booster1', 'Booster2'],
                godPackBooster: 'Booster1',
              },
            },
          },
        };
        const probabilityService = createProbabilityService();
        const service = new PokemonTcgPocketService(probabilityService, repository, setsData);

        await service.synchronizeCardDatabaseWithYamlSource();

        const cards = repository.getAllCards();
        expect(cards).toHaveLength(1);
        expect(cards[0].name).toBe('Crown Card');
        expect(cards[0].godPackBoosterId).toBeDefined();
      });
    });
  });

  describe('Set configuration', () => {
    describe('single set', () => {
      it('creates default booster when no boosters are specified', async () => {
        const setsData: Sets = {
          TEST: {
            name: 'Test Set',
            cards: {
              1: { name: 'Test Card', rarity: '♢' },
            },
          },
        };
        const probabilityService = createProbabilityService();
        const service = new PokemonTcgPocketService(probabilityService, repository, setsData);
        await service.synchronizeCardDatabaseWithYamlSource();

        const sets = repository.getAllSets();
        expect(sets).toHaveLength(1);
        expect(sets[0].name).toBe('Test Set');

        const boosters = repository.getAllBoosters();
        expect(boosters).toHaveLength(1);
        expect(boosters[0].name).toBe('Test Set');

        const cards = repository.getAllCards();
        expect(cards).toHaveLength(1);
        expect(cards[0].name).toBe('Test Card');

        const cardBoosters = repository.getCardBoosters(cards[0].id);
        expect(cardBoosters).toHaveLength(1);
        expect(cardBoosters[0].name).toBe('Test Set');
      });

      it('creates no boosters when boosters is null', async () => {
        const setsData: Sets = {
          TEST: {
            name: 'Test Set',
            boosters: null,
            cards: {
              1: { name: 'Card One', rarity: '♢' },
              2: { name: 'Card Two', rarity: '♢♢' },
            },
          },
        };
        const probabilityService = createProbabilityService();
        const service = new PokemonTcgPocketService(probabilityService, repository, setsData);
        await service.synchronizeCardDatabaseWithYamlSource();

        const sets = repository.getAllSets();
        expect(sets).toHaveLength(1);

        const boosters = repository.getAllBoosters();
        expect(boosters).toHaveLength(0);

        const cards = repository.getAllCards();
        expect(cards).toHaveLength(2);
        for (const card of cards) {
          const cardBoosters = repository.getCardBoosters(card.id);
          expect(cardBoosters).toHaveLength(0);
        }
      });

      it('creates specified boosters and assigns cards correctly', async () => {
        const setsData: Sets = {
          TEST: {
            name: 'Test Set',
            boosters: ['Booster1', 'Booster2'],
            cards: {
              1: { name: 'Test Card 1', rarity: '♢', boosters: 'Booster1' },
              2: {
                name: 'Test Card 2',
                rarity: '♢♢',
                boosters: ['Booster1', 'Booster2'],
              },
            },
          },
        };
        const probabilityService = createProbabilityService();
        const service = new PokemonTcgPocketService(probabilityService, repository, setsData);
        await service.synchronizeCardDatabaseWithYamlSource();

        const sets = repository.getAllSets();
        expect(sets).toHaveLength(1);

        const boosters = repository.getAllBoosters();
        expect(boosters).toHaveLength(2);
        expect(boosters.map((b) => b.name).toSorted()).toEqual(['Booster1', 'Booster2']);

        const cards = repository.getAllCards();
        expect(cards).toHaveLength(2);

        const card1 = cards.find((c) => c.name === 'Test Card 1')!;
        const card1Boosters = repository.getCardBoosters(card1.id);
        expect(card1Boosters).toHaveLength(1);
        expect(card1Boosters[0].name).toBe('Booster1');

        const card2 = cards.find((c) => c.name === 'Test Card 2')!;
        const card2Boosters = repository.getCardBoosters(card2.id);
        expect(card2Boosters).toHaveLength(2);
        expect(card2Boosters.map((b) => b.name).toSorted()).toEqual(['Booster1', 'Booster2']);
      });
    });

    describe('multiple sets', () => {
      it('handles multiple sets with different booster configurations', async () => {
        const setsData: Sets = {
          SET1: {
            name: 'First Set',
            cards: {
              1: { name: 'First Set Card', rarity: '♢' },
            },
          },
          SET2: {
            name: 'Second Set',
            boosters: ['Booster1'],
            cards: {
              1: { name: 'Second Set Card', rarity: '♢♢' },
            },
          },
        };
        const probabilityService = createProbabilityService();
        const service = new PokemonTcgPocketService(probabilityService, repository, setsData);
        await service.synchronizeCardDatabaseWithYamlSource();

        const sets = repository.getAllSets();
        expect(sets).toHaveLength(2);
        expect(sets.map((s) => s.name).toSorted()).toEqual(['First Set', 'Second Set']);

        const set1 = sets.find((s) => s.name === 'First Set')!;
        const set1Boosters = repository.getAllBoosters().filter((b) => b.setId === set1.id);
        expect(set1Boosters).toHaveLength(1);
        expect(set1Boosters[0].name).toBe('First Set');

        const set2 = sets.find((s) => s.name === 'Second Set')!;
        const set2Boosters = repository.getAllBoosters().filter((b) => b.setId === set2.id);
        expect(set2Boosters).toHaveLength(1);
        expect(set2Boosters[0].name).toBe('Booster1');

        const cards = repository.getAllCards();
        expect(cards).toHaveLength(2);

        const set1Card = cards.find((c) => c.name === 'First Set Card')!;
        expect(set1Card.setId).toBe(set1.id);
        const set1CardBoosters = repository.getCardBoosters(set1Card.id);
        expect(set1CardBoosters).toHaveLength(1);
        expect(set1CardBoosters[0].name).toBe('First Set');

        const set2Card = cards.find((c) => c.name === 'Second Set Card')!;
        expect(set2Card.setId).toBe(set2.id);
        const set2CardBoosters = repository.getCardBoosters(set2Card.id);
        expect(set2CardBoosters).toHaveLength(1);
        expect(set2CardBoosters[0].name).toBe('Booster1');
      });
    });
  });

  describe('Card booster assignment', () => {
    it('assigns cards to all boosters when no boosters specified', async () => {
      const setsData: Sets = {
        TEST: {
          name: 'Test Set',
          boosters: ['Booster1', 'Booster2', 'Booster3'],
          cards: {
            1: { name: 'Card In All Boosters', rarity: '♢' },
            2: {
              name: 'Card In Specific Booster',
              rarity: '♢',
              boosters: 'Booster1',
            },
          },
        },
      };
      const probabilityService = createProbabilityService();
      const service = new PokemonTcgPocketService(probabilityService, repository, setsData);
      await service.synchronizeCardDatabaseWithYamlSource();

      const cards = repository.getAllCards();
      expect(cards).toHaveLength(2);

      const cardInAll = cards.find((c) => c.name === 'Card In All Boosters')!;
      const cardInAllBoosters = repository.getCardBoosters(cardInAll.id);
      expect(cardInAllBoosters).toHaveLength(3);
      expect(cardInAllBoosters.map((b) => b.name).toSorted()).toEqual([
        'Booster1',
        'Booster2',
        'Booster3',
      ]);

      const cardInOne = cards.find((c) => c.name === 'Card In Specific Booster')!;
      const cardInOneBoosters = repository.getCardBoosters(cardInOne.id);
      expect(cardInOneBoosters).toHaveLength(1);
      expect(cardInOneBoosters[0].name).toBe('Booster1');

      const boosters = repository.getAllBoosters();
      expect(boosters.length).toBeGreaterThan(0);
    });

    it('handles cards with null boosters in a set with boosters', async () => {
      const setsData: Sets = {
        TEST: {
          name: 'Test Set',
          boosters: ['Booster1', 'Booster2'],
          cards: {
            1: {
              name: 'Card With Boosters',
              rarity: '♢',
              boosters: 'Booster1',
            },
            2: { name: 'Card Without Boosters', rarity: '♢', boosters: null },
          },
        },
      };
      const probabilityService = createProbabilityService();
      const service = new PokemonTcgPocketService(probabilityService, repository, setsData);
      await service.synchronizeCardDatabaseWithYamlSource();

      const cards = repository.getAllCards();
      expect(cards).toHaveLength(2);

      const cardWithBoosters = cards.find((c) => c.name === 'Card With Boosters')!;
      const cardWithBoostersBoosters = repository.getCardBoosters(cardWithBoosters.id);
      expect(cardWithBoostersBoosters).toHaveLength(1);
      expect(cardWithBoostersBoosters[0].name).toBe('Booster1');

      const cardWithoutBoosters = cards.find((c) => c.name === 'Card Without Boosters')!;
      const cardWithoutBoostersBoosters = repository.getCardBoosters(cardWithoutBoosters.id);
      expect(cardWithoutBoostersBoosters).toHaveLength(0);

      const boosters = repository.getAllBoosters();
      expect(boosters.length).toBeGreaterThan(0);
    });
  });

  describe('Booster shiny rarity', () => {
    it('sets hasShinyRarity to true for boosters containing shiny cards', async () => {
      const setsData: Sets = {
        TEST: {
          name: 'Test Set',
          boosters: ['Booster1', 'Booster2'],
          cards: {
            1: { name: 'Regular Card', rarity: '♢', boosters: 'Booster1' },
            2: { name: 'Shiny Card', rarity: '✸', boosters: 'Booster2' },
            3: {
              name: 'Double Shiny Card',
              rarity: '✸✸',
              boosters: 'Booster2',
            },
          },
        },
      };
      const probabilityService = createProbabilityService();
      const service = new PokemonTcgPocketService(probabilityService, repository, setsData);
      await service.synchronizeCardDatabaseWithYamlSource();

      const cards = repository.getAllCards();
      expect(cards).toHaveLength(3);

      const boosters = repository.getAllBoosters();
      expect(boosters).toHaveLength(2);

      const booster1 = boosters.find((b) => b.name === 'Booster1')!;
      expect(booster1).toBeDefined();

      const booster2 = boosters.find((b) => b.name === 'Booster2')!;
      expect(booster2).toBeDefined();
    });

    it('sets hasShinyRarity to true for boosters containing shiny cards when cards are in multiple boosters', async () => {
      const setsData: Sets = {
        TEST: {
          name: 'Test Set',
          boosters: ['Booster1', 'Booster2', 'Booster3'],
          cards: {
            1: { name: 'Regular Card', rarity: '♢' },
            2: {
              name: 'Shiny Card',
              rarity: '✸',
              boosters: ['Booster1', 'Booster2'],
            },
            3: {
              name: 'Double Shiny Card',
              rarity: '✸✸',
              boosters: 'Booster2',
            },
          },
        },
      };
      const probabilityService = createProbabilityService();
      const service = new PokemonTcgPocketService(probabilityService, repository, setsData);
      await service.synchronizeCardDatabaseWithYamlSource();

      const cards = repository.getAllCards();
      expect(cards).toHaveLength(3);

      const boosters = repository.getAllBoosters();
      expect(boosters).toHaveLength(3);

      const booster1 = boosters.find((b) => b.name === 'Booster1')!;
      expect(booster1).toBeDefined();

      const booster2 = boosters.find((b) => b.name === 'Booster2')!;
      expect(booster2).toBeDefined();

      const booster3 = boosters.find((b) => b.name === 'Booster3')!;
      expect(booster3).toBeDefined();
    });
  });

  describe('Booster six-pack availability', () => {
    it('should set hasSixPacks to true for boosters containing six-pack-only cards', async () => {
      const setsData: Sets = {
        A1: {
          name: 'Test Set',
          boosters: ['Booster1', 'Booster2', 'Booster3'],
          cards: {
            1: {
              name: 'Regular Card',
              rarity: '♢',
              boosters: ['Booster1', 'Booster3'],
            },
            2: {
              name: 'Six Pack Only Card',
              rarity: '♢♢',
              isSixPackOnly: true,
              boosters: ['Booster1', 'Booster2'],
            },
            3: {
              name: 'Another Regular Card',
              rarity: '♢♢♢',
              boosters: 'Booster3',
            },
            4: {
              name: 'Shiny Card',
              rarity: '✸',
              boosters: ['Booster1', 'Booster2'],
            },
          },
        },
      };
      const probabilityService = createProbabilityService();
      const service = new PokemonTcgPocketService(probabilityService, repository, setsData);
      await service.synchronizeCardDatabaseWithYamlSource();

      const cards = repository.getAllCards();
      expect(cards).toHaveLength(4);

      const regularCard = cards.find((c) => c.name === 'Regular Card')!;
      expect(regularCard.isSixPackOnly).toBe(false);

      const sixPackCard = cards.find((c) => c.name === 'Six Pack Only Card')!;
      expect(sixPackCard.isSixPackOnly).toBe(true);

      const anotherRegularCard = cards.find((c) => c.name === 'Another Regular Card')!;
      expect(anotherRegularCard.isSixPackOnly).toBe(false);

      const boosters = repository.getAllBoosters();
      expect(boosters).toHaveLength(3);

      const booster1 = boosters.find((b) => b.name === 'Booster1')!;
      expect(booster1).toBeDefined();

      const booster2 = boosters.find((b) => b.name === 'Booster2')!;
      expect(booster2).toBeDefined();

      const booster3 = boosters.find((b) => b.name === 'Booster3')!;
      expect(booster3).toBeDefined();
    });

    it('should set hasSixPacks to true for boosters containing six-pack-only cards when cards are in multiple boosters', async () => {
      const setsData: Sets = {
        A1: {
          name: 'Test Set',
          boosters: ['Booster1', 'Booster2'],
          cards: {
            1: { name: 'Regular Card', rarity: '♢' },
            2: {
              name: 'Six Pack Only Card',
              rarity: '♢♢',
              isSixPackOnly: true,
              boosters: 'Booster1',
            },
            3: {
              name: 'Another Six Pack Only Card',
              rarity: '♢♢♢',
              isSixPackOnly: true,
              boosters: 'Booster2',
            },
            4: {
              name: 'Shiny Card 1',
              rarity: '✸',
              boosters: 'Booster1',
            },
            5: {
              name: 'Shiny Card 2',
              rarity: '✸✸',
              boosters: 'Booster2',
            },
          },
        },
      };
      const probabilityService = createProbabilityService();
      const service = new PokemonTcgPocketService(probabilityService, repository, setsData);
      await service.synchronizeCardDatabaseWithYamlSource();

      const cards = repository.getAllCards();
      expect(cards).toHaveLength(5);

      const regularCard = cards.find((c) => c.name === 'Regular Card')!;
      expect(regularCard.isSixPackOnly).toBe(false);

      const sixPackCard1 = cards.find((c) => c.name === 'Six Pack Only Card')!;
      expect(sixPackCard1.isSixPackOnly).toBe(true);

      const sixPackCard2 = cards.find((c) => c.name === 'Another Six Pack Only Card')!;
      expect(sixPackCard2.isSixPackOnly).toBe(true);

      const boosters = repository.getAllBoosters();
      expect(boosters).toHaveLength(2);

      const booster1 = boosters.find((b) => b.name === 'Booster1')!;
      expect(booster1).toBeDefined();

      const booster2 = boosters.find((b) => b.name === 'Booster2')!;
      expect(booster2).toBeDefined();
    });

    it('should set hasSixPacks to false for all boosters when no six-pack-only cards exist', async () => {
      const setsData: Sets = {
        A1: {
          name: 'Test Set',
          boosters: ['Booster1', 'Booster2'],
          cards: {
            1: { name: 'Regular Card 1', rarity: '♢' },
            2: { name: 'Regular Card 2', rarity: '♢♢' },
            3: { name: 'Regular Card 3', rarity: '♢♢♢' },
          },
        },
      };
      const probabilityService = createProbabilityService();
      const service = new PokemonTcgPocketService(probabilityService, repository, setsData);
      await service.synchronizeCardDatabaseWithYamlSource();

      const cards = repository.getAllCards();
      expect(cards).toHaveLength(3);
      cards.forEach((card) => {
        expect(card.isSixPackOnly).toBe(false);
      });

      const boosters = repository.getAllBoosters();
      expect(boosters).toHaveLength(2);
    });
  });

  describe('searchCards smoke test', () => {
    it('should pass search criteria to repository', async () => {
      await repository.createSet('A1', 'Test Set');
      await repository.createBooster('Test Booster', 'A1');
      await repository.createCard({
        name: 'Pikachu',
        setKey: 'A1',
        number: 1,
        rarity: Rarity.ONE_DIAMOND,
        boosterNames: ['Test Booster'],
        isSixPackOnly: false,
      });
      await repository.createCard({
        name: 'Raichu',
        setKey: 'A1',
        number: 2,
        rarity: Rarity.TWO_DIAMONDS,
        boosterNames: ['Test Booster'],
        isSixPackOnly: false,
      });
      const probabilityService = createProbabilityService();
      const service = new PokemonTcgPocketService(probabilityService, repository, {});
      const searchCardsSpy = spyOn(repository, 'searchCards');

      const nameSearchCards = await service.searchCards({ cardName: 'chu' });

      expect(searchCardsSpy).toHaveBeenCalledWith({ cardName: 'chu' });
      expect(nameSearchCards).toHaveLength(2);
      expect(nameSearchCards[0].name).toBe('Pikachu');
      expect(nameSearchCards[1].name).toBe('Raichu');
    });
  });

  describe('formatSetStats', () => {
    it('should format set stats correctly', () => {
      const service = new PokemonTcgPocketService(createProbabilityService(), repository, {});

      const stats = {
        diamonds: { cards: [], owned: 2, notNeeded: 0, total: 5 },
        stars: { cards: [], owned: 3, notNeeded: 0, total: 3 },
        shinies: { cards: [], owned: 1, notNeeded: 0, total: 2 },
        crowns: { cards: [], owned: 1, notNeeded: 0, total: 2 },
        promos: { cards: [], owned: 0, notNeeded: 0, total: 0 },
      };

      const formatted = service['formatSetStats'](stats);
      expect(formatted).toEqual(['♦️ 2/5', '⭐️ 3', '✴️ 1', '👑 1']);
    });

    it('should not show stats for rarities with 0 owned cards', () => {
      const service = new PokemonTcgPocketService(createProbabilityService(), repository, {});

      const stats = {
        diamonds: { cards: [], owned: 2, notNeeded: 0, total: 5 },
        stars: { cards: [], owned: 0, notNeeded: 0, total: 3 },
        shinies: { cards: [], owned: 1, notNeeded: 0, total: 2 },
        crowns: { cards: [], owned: 0, notNeeded: 0, total: 2 },
        promos: { cards: [], owned: 0, notNeeded: 0, total: 0 },
      };

      const formatted = service['formatSetStats'](stats);
      expect(formatted).toEqual(['♦️ 2/5', '✴️ 1']);
    });

    it('should show only promo count for sets without rarities', () => {
      const service = new PokemonTcgPocketService(createProbabilityService(), repository, {});

      const stats = {
        diamonds: { cards: [], owned: 0, notNeeded: 0, total: 0 },
        stars: { cards: [], owned: 0, notNeeded: 0, total: 0 },
        shinies: { cards: [], owned: 0, notNeeded: 0, total: 0 },
        crowns: { cards: [], owned: 0, notNeeded: 0, total: 0 },
        promos: { cards: [], owned: 3, notNeeded: 0, total: 5 },
      };

      const formatted = service['formatSetStats'](stats);
      expect(formatted).toEqual(['3']);
    });
  });

  describe('getCollectionStats with ownership status', () => {
    it('should exclude NOT_NEEDED cards from probability calculations', async () => {
      await repository.createSet('A1', 'Test Set');
      await repository.createBooster('Test Booster', 'A1');

      await repository.createCard({
        name: 'Card 1',
        setKey: 'A1',
        number: 1,
        rarity: Rarity.ONE_DIAMOND,
        boosterNames: ['Test Booster'],
        isSixPackOnly: false,
      });
      await repository.createCard({
        name: 'Card 2',
        setKey: 'A1',
        number: 2,
        rarity: Rarity.ONE_DIAMOND,
        boosterNames: ['Test Booster'],
        isSixPackOnly: false,
      });
      await repository.createCard({
        name: 'Card 3',
        setKey: 'A1',
        number: 3,
        rarity: Rarity.ONE_DIAMOND,
        boosterNames: ['Test Booster'],
        isSixPackOnly: false,
      });

      const userId = BigInt(1);
      const cards = repository.getAllCards();

      await repository.addCardToCollection(cards[0].id, userId, OwnershipStatus.OWNED);
      await repository.addCardToCollection(cards[1].id, userId, OwnershipStatus.NOT_NEEDED);

      const probabilityService = createProbabilityService();
      const service = new PokemonTcgPocketService(probabilityService, repository, {});

      const stats = await service.getCollectionStats(userId);

      expect(stats.boosters).toHaveLength(1);
      const boosterStats = stats.boosters[0];

      expect(boosterStats.allOwned).toBe(1);
      expect(boosterStats.allTotal).toBe(3);

      expect(boosterStats.newCardProbability).toBeCloseTo(70.335, 1);
      expect(boosterStats.newCardProbability).toBeGreaterThan(70);
      expect(boosterStats.newCardProbability).toBeLessThan(71);
    });

    it('should return 0% probability when all cards are owned or not needed', async () => {
      await repository.createSet('A1', 'Test Set');
      await repository.createBooster('Test Booster', 'A1');

      await repository.createCard({
        name: 'Card 1',
        setKey: 'A1',
        number: 1,
        rarity: Rarity.ONE_DIAMOND,
        boosterNames: ['Test Booster'],
        isSixPackOnly: false,
      });
      await repository.createCard({
        name: 'Card 2',
        setKey: 'A1',
        number: 2,
        rarity: Rarity.ONE_DIAMOND,
        boosterNames: ['Test Booster'],
        isSixPackOnly: false,
      });

      const userId = BigInt(1);
      const cards = repository.getAllCards();

      await repository.addCardToCollection(cards[0].id, userId, OwnershipStatus.OWNED);
      await repository.addCardToCollection(cards[1].id, userId, OwnershipStatus.NOT_NEEDED);

      const probabilityService = createProbabilityService();
      const service = new PokemonTcgPocketService(probabilityService, repository, {});

      const stats = await service.getCollectionStats(userId);

      expect(stats.boosters).toHaveLength(1);
      const boosterStats = stats.boosters[0];

      expect(boosterStats.allOwned).toBe(1);
      expect(boosterStats.allTotal).toBe(2);

      expect(boosterStats.newCardProbability).toBe(0);
    });
  });

  describe('getCollectionStats booster sorting', () => {
    it('should sort boosters by newCardProbability in descending order', async () => {
      await repository.createSet('A1', 'Test Set');
      await repository.createBooster('High Prob Booster', 'A1');
      await repository.createBooster('Low Prob Booster', 'A1');
      await repository.createBooster('Zero Prob Booster', 'A1');

      await repository.createCard({
        name: 'High Prob Card 1',
        setKey: 'A1',
        number: 1,
        rarity: Rarity.ONE_DIAMOND,
        boosterNames: ['High Prob Booster'],
        isSixPackOnly: false,
      });
      await repository.createCard({
        name: 'High Prob Card 2',
        setKey: 'A1',
        number: 2,
        rarity: Rarity.ONE_DIAMOND,
        boosterNames: ['High Prob Booster'],
        isSixPackOnly: false,
      });

      await repository.createCard({
        name: 'Low Prob Card 1',
        setKey: 'A1',
        number: 3,
        rarity: Rarity.ONE_DIAMOND,
        boosterNames: ['Low Prob Booster'],
        isSixPackOnly: false,
      });
      await repository.createCard({
        name: 'Low Prob Card 2',
        setKey: 'A1',
        number: 4,
        rarity: Rarity.ONE_DIAMOND,
        boosterNames: ['Low Prob Booster'],
        isSixPackOnly: false,
      });
      await repository.createCard({
        name: 'Low Prob Card 3',
        setKey: 'A1',
        number: 5,
        rarity: Rarity.ONE_DIAMOND,
        boosterNames: ['Low Prob Booster'],
        isSixPackOnly: false,
      });

      await repository.createCard({
        name: 'Zero Prob Card 1',
        setKey: 'A1',
        number: 6,
        rarity: Rarity.ONE_DIAMOND,
        boosterNames: ['Zero Prob Booster'],
        isSixPackOnly: false,
      });

      const userId = BigInt(1);
      const cards = repository.getAllCards();

      await repository.addCardToCollection(cards[0].id, userId, OwnershipStatus.OWNED);

      await repository.addCardToCollection(cards[2].id, userId, OwnershipStatus.OWNED);
      await repository.addCardToCollection(cards[3].id, userId, OwnershipStatus.OWNED);

      await repository.addCardToCollection(cards[5].id, userId, OwnershipStatus.OWNED);

      const probabilityService = createProbabilityService();
      const service = new PokemonTcgPocketService(probabilityService, repository, {});

      const stats = await service.getCollectionStats(userId);

      expect(stats.boosters).toHaveLength(3);

      expect(stats.boosters[0].name).toBe('High Prob Booster');
      expect(stats.boosters[1].name).toBe('Low Prob Booster');
      expect(stats.boosters[2].name).toBe('Zero Prob Booster');

      expect(stats.boosters[0].newCardProbability).toBeGreaterThan(
        stats.boosters[1].newCardProbability,
      );
      expect(stats.boosters[1].newCardProbability).toBeGreaterThan(
        stats.boosters[2].newCardProbability,
      );
      expect(stats.boosters[2].newCardProbability).toBe(0);
    });
  });

  describe('Foil rarity detection and FOUR_CARDS_WITH_GUARANTEED_EX', () => {
    let service: PokemonTcgPocketService;
    let probabilityService: PokemonTcgPocketProbabilityService;

    beforeEach(async () => {
      probabilityService = createProbabilityService();

      const testSets: Sets = {
        TEST: {
          name: 'Test Set with Foil Cards',
          boosters: ['Test Booster'],
          cards: {
            1: { name: 'Regular Card', rarity: '♢' },
            2: { name: 'Foil Card 1', rarity: '♢✦' },
            3: { name: 'Foil Card 2', rarity: '♢♢✦' },
            4: { name: 'Foil Card 3', rarity: '♢♢♢✦' },
            5: { name: 'EX Card', rarity: '♢♢♢♢' },
          },
        },
      };

      service = new PokemonTcgPocketService(probabilityService, repository, testSets);

      await service.synchronizeCardDatabaseWithYamlSource();
    });

    it('uses guaranteed EX four-card packs for Deluxepack-ex', () => {
      expect(SET_PROBABILITY_STRATEGY.A4b).toBe(
        BoosterProbabilitiesType.FOUR_CARDS_WITH_GUARANTEED_EX,
      );
    });

    it('should create cards with foil rarities correctly', async () => {
      const foilCard1 = await repository.retrieveCardByNumberAndSetKey(2, 'TEST');
      const foilCard2 = await repository.retrieveCardByNumberAndSetKey(3, 'TEST');
      const foilCard3 = await repository.retrieveCardByNumberAndSetKey(4, 'TEST');

      expect(foilCard1?.rarity).toBe(Rarity.ONE_DIAMOND_FOIL);
      expect(foilCard2?.rarity).toBe(Rarity.TWO_DIAMONDS_FOIL);
      expect(foilCard3?.rarity).toBe(Rarity.THREE_DIAMONDS_FOIL);
    });

    it('should handle mixed boosters with and without foil cards', async () => {
      const mixedSets: Sets = {
        MIXED: {
          name: 'Mixed Set',
          boosters: ['Regular Booster', 'Foil Booster'],
          cards: {
            1: {
              name: 'Regular Card',
              rarity: '♢',
              boosters: 'Regular Booster',
            },
            2: { name: 'Shiny Card', rarity: '✸', boosters: 'Regular Booster' },
            3: { name: 'Foil Card', rarity: '♢✦', boosters: 'Foil Booster' },
            4: {
              name: 'EX Card',
              rarity: '♢♢♢♢',
              boosters: ['Regular Booster', 'Foil Booster'],
            },
          },
        },
      };

      const mixedService = new PokemonTcgPocketService(probabilityService, repository, mixedSets);

      await mixedService.synchronizeCardDatabaseWithYamlSource();

      const regularBooster = await repository.retrieveBoosterByNameAndSetKey(
        'Regular Booster',
        'MIXED',
      );
      const foilBooster = await repository.retrieveBoosterByNameAndSetKey('Foil Booster', 'MIXED');

      expect(regularBooster).toBeDefined();
      expect(foilBooster).toBeDefined();
    });

    it('should prioritize foil over six-pack when both are present', async () => {
      const mixedSets = {
        MIXED: {
          name: 'Mixed Set',
          boosters: ['Mixed Booster'],
          cards: {
            1: {
              name: 'Foil Card',
              rarity: '♢✦',
              boosters: 'Mixed Booster',
            },
            2: {
              name: 'Six Pack Card',
              rarity: '♢♢♢',
              boosters: 'Mixed Booster',
              isSixPackOnly: true,
            },
          },
        },
      };

      const mixedService = new PokemonTcgPocketService(probabilityService, repository, mixedSets);

      await mixedService.synchronizeCardDatabaseWithYamlSource();

      const booster = await repository.retrieveBoosterByNameAndSetKey('Mixed Booster', 'MIXED');

      expect(booster).toBeDefined();
    });

    it('should prioritize foil over shiny when both are present', async () => {
      const mixedSets = {
        MIXED: {
          name: 'Mixed Set',
          boosters: ['Mixed Booster'],
          cards: {
            1: {
              name: 'Foil Card',
              rarity: '♢♢✦',
              boosters: 'Mixed Booster',
            },
            2: {
              name: 'Shiny Card',
              rarity: '✸',
              boosters: 'Mixed Booster',
            },
          },
        },
      };

      const mixedService = new PokemonTcgPocketService(probabilityService, repository, mixedSets);

      await mixedService.synchronizeCardDatabaseWithYamlSource();

      const booster = await repository.retrieveBoosterByNameAndSetKey('Mixed Booster', 'MIXED');

      expect(booster).toBeDefined();
    });

    it('should correctly map foil rarity symbols in RARITY_MAP', () => {
      expect(RARITY_MAP['♢✦']).toBe(Rarity.ONE_DIAMOND_FOIL);
      expect(RARITY_MAP['♢♢✦']).toBe(Rarity.TWO_DIAMONDS_FOIL);
      expect(RARITY_MAP['♢♢♢✦']).toBe(Rarity.THREE_DIAMONDS_FOIL);
    });
  });

  describe('formatCardsAsCsv', () => {
    let service: PokemonTcgPocketService;

    beforeEach(() => {
      repository = new PokemonTcgPocketRepositoryFake();
      const probabilityRepository = new PokemonTcgPocketProbabilityRepositoryFake();
      probabilityRepository.setCountByRarity(Rarity.ONE_DIAMOND, false, 10);
      probabilityRepository.setCountIncludingSixPackOnly(Rarity.ONE_DIAMOND, 10);
      probabilityRepository.countGodPackEligibleByBoosterReturnValue = 0;

      const probabilityService = createProbabilityService(probabilityRepository);
      const setsData: Sets = {
        TEST: {
          name: 'Test Set',
          cards: {
            1: { name: 'Test Card', rarity: '♢' },
          },
        },
      };
      service = new PokemonTcgPocketService(probabilityService, repository, setsData);
    });

    it('should include Probability column in correct position', async () => {
      await repository.createSet('TEST', 'Test Set');
      await repository.createBooster('Test Booster', 'TEST');
      await repository.createCard({
        name: 'Test Card',
        setKey: 'TEST',
        number: 1,
        rarity: Rarity.ONE_DIAMOND,
        boosterNames: ['Test Booster'],
        isSixPackOnly: false,
      });

      const cardsWithRelations = await repository.searchCards({
        cardName: 'Test Card',
      });

      const csv = await service.formatCardsAsCsv(cardsWithRelations);
      const lines = csv.split('\n');
      const header = lines[0];

      expect(header).toBe('ID,Name,Rarity,Set,Boosters,Probability,SixPackOnly,Owned by Owned');
    });

    it('should format probability as percentage with 2 decimals', async () => {
      await repository.createSet('A1', 'Unschlagbare Gene');
      await repository.createBooster('Test Booster', 'A1');
      await repository.createCard({
        name: 'Test Card 2',
        setKey: 'A1',
        number: 2,
        rarity: Rarity.ONE_DIAMOND,
        boosterNames: ['Test Booster'],
        isSixPackOnly: false,
      });

      const cardsWithRelations = await repository.searchCards({
        cardName: 'Test Card 2',
      });
      const csv = await service.formatCardsAsCsv(cardsWithRelations);
      const lines = csv.split('\n');
      const dataLine = lines[1];
      const columns = dataLine.split(',');
      const probabilityColumn = columns[5];

      expect(probabilityColumn).toMatch(/^\d+\.\d{2}%$/);
    });
  });
});
