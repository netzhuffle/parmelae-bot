import { describe, beforeEach, it, afterEach, expect } from 'bun:test';

import { createTestToolConfig, ToolContext } from '../ChatGptAgentService.js';
import { OwnershipStatus } from '../generated/prisma/enums.js';
import { createPokemonTcgPocketProbabilityServiceFake } from '../PokemonTcgPocket/Fakes/PokemonTcgPocketProbabilityRepositoryFake.js';
import { PokemonTcgPocketRepositoryFake } from '../PokemonTcgPocket/Fakes/PokemonTcgPocketRepositoryFake.js';
import { PokemonTcgPocketProbabilityService } from '../PokemonTcgPocket/PokemonTcgPocketProbabilityService.js';
import { PokemonTcgPocketService } from '../PokemonTcgPocket/PokemonTcgPocketService.js';
import { pokemonCardRangeAddTool } from './pokemonCardRangeAddTool.js';

describe('pokemonCardRangeAdd', () => {
  let repository: PokemonTcgPocketRepositoryFake;
  let probabilityService: PokemonTcgPocketProbabilityService;
  let config: { configurable: ToolContext };

  beforeEach(async () => {
    repository = new PokemonTcgPocketRepositoryFake();
    probabilityService = createPokemonTcgPocketProbabilityServiceFake();
    config = createTestToolConfig({
      userId: BigInt(1),
      pokemonTcgPocketService: new PokemonTcgPocketService(probabilityService, repository, {}),
    });

    await repository.createSet('A1', 'Test Set');
    await repository.createBooster('Test Booster', 'A1');

    for (let i = 1; i <= 5; i++) {
      await repository.createCard({
        name: `Card ${i}`,
        setKey: 'A1',
        number: i,
        rarity: null,
        boosterNames: ['Test Booster'],
        isSixPackOnly: false,
      });
    }
  });

  afterEach(() => {
    repository.clear();
  });

  describe('input validation', () => {
    it('should reject start number greater than end number', async () => {
      const result = await pokemonCardRangeAddTool.invoke(
        {
          setKey: 'A1',
          startNumber: 10,
          endNumber: 5,
        },
        config,
      );

      expect(result).toBe(
        'Start number (10) cannot be greater than end number (5). Please check your range.',
      );
    });

    it('should handle non-existent set', async () => {
      const result = await pokemonCardRangeAddTool.invoke(
        {
          setKey: 'A2',
          startNumber: 1,
          endNumber: 3,
        },
        config,
      );

      expect(result).toBe(
        'No cards found in range A2-001 to A2-003. Please check that the set key and range are valid.',
      );
    });

    it('should handle range with no cards', async () => {
      const result = await pokemonCardRangeAddTool.invoke(
        {
          setKey: 'A1',
          startNumber: 10,
          endNumber: 20,
        },
        config,
      );

      expect(result).toBe(
        'No cards found in range A1-010 to A1-020. Please check that the set key and range are valid.',
      );
    });

    it('should handle partial range with missing cards', async () => {
      const result = await pokemonCardRangeAddTool.invoke(
        {
          setKey: 'A1',
          startNumber: 1,
          endNumber: 10,
        },
        config,
      );

      expect(result).toBe(
        'Found only 5 of 10 expected cards in range A1-001 to A1-010. 5 cards are missing from this range. Please verify the range contains valid card numbers.',
      );
    });
  });

  describe('card addition logic', () => {
    it('should add multiple cards from range', async () => {
      const result = await pokemonCardRangeAddTool.invoke(
        {
          setKey: 'A1',
          startNumber: 2,
          endNumber: 4,
        },
        config,
      );

      expect(result).toContain('Successfully added 3 cards to');
      expect(result).toContain('A1-002,Card 2');
      expect(result).toContain('A1-003,Card 3');
      expect(result).toContain('A1-004,Card 4');
    });

    it('should handle single card range', async () => {
      const result = await pokemonCardRangeAddTool.invoke(
        {
          setKey: 'A1',
          startNumber: 1,
          endNumber: 1,
        },
        config,
      );

      expect(result).toContain('Successfully added 1 cards to');
      expect(result).toContain('A1-001,Card 1');
    });

    it('should handle already owned cards (upsert behavior)', async () => {
      const cards = await repository.searchCards({
        setKey: 'A1',
        cardNumber: 2,
      });
      await repository.addCardToCollection(cards[0].id, BigInt(1));

      const result = await pokemonCardRangeAddTool.invoke(
        {
          setKey: 'A1',
          startNumber: 1,
          endNumber: 3,
        },
        config,
      );

      expect(result).toContain('Successfully added 3 cards to');
      expect(result).toContain('A1-001,Card 1');
      expect(result).toContain('A1-002,Card 2');
      expect(result).toContain('A1-003,Card 3');
    });

    it('should update NOT_NEEDED cards to OWNED', async () => {
      const cards = await repository.searchCards({
        setKey: 'A1',
        cardNumber: 2,
      });
      await repository.addCardToCollection(cards[0].id, BigInt(1), OwnershipStatus.NOT_NEEDED);

      const result = await pokemonCardRangeAddTool.invoke(
        {
          setKey: 'A1',
          startNumber: 1,
          endNumber: 3,
        },
        config,
      );

      expect(result).toContain('Successfully added 3 cards to');
      expect(result).toContain('A1-002,Card 2');

      const updatedCards = await repository.searchCards({
        setKey: 'A1',
        cardNumber: 2,
      });
      const ownership = updatedCards[0].ownership.find((o) => o.userId === BigInt(1));
      expect(ownership?.status).toBe(OwnershipStatus.OWNED);
    });

    it('should handle range with mixed ownership statuses', async () => {
      const cards = await repository.searchCards({ setKey: 'A1' });

      await repository.addCardToCollection(cards[0].id, BigInt(1), OwnershipStatus.OWNED);

      await repository.addCardToCollection(cards[1].id, BigInt(1), OwnershipStatus.NOT_NEEDED);

      const result = await pokemonCardRangeAddTool.invoke(
        {
          setKey: 'A1',
          startNumber: 1,
          endNumber: 4,
        },
        config,
      );

      expect(result).toContain('Successfully added 4 cards to');
      expect(result).toContain('A1-001,Card 1');
      expect(result).toContain('A1-002,Card 2');
      expect(result).toContain('A1-003,Card 3');
      expect(result).toContain('A1-004,Card 4');

      for (let i = 1; i <= 4; i++) {
        const updatedCards = await repository.searchCards({
          setKey: 'A1',
          cardNumber: i,
        });
        const ownership = updatedCards[0].ownership.find((o) => o.userId === BigInt(1));
        expect(ownership?.status).toBe(OwnershipStatus.OWNED);
      }
    });
  });
});
