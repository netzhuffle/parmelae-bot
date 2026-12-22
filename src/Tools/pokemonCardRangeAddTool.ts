import { tool } from '@langchain/core/tools';
import { LangGraphRunnableConfig } from '@langchain/langgraph';
import * as z from 'zod';

import { getToolContext } from '../ChatGptAgentService.js';
import { SET_KEY_VALUES, SET_KEY_NAMES } from '../PokemonTcgPocket/PokemonTcgPocketService.js';
import { POKEMON_CARD_ADD_TOOL_NAME } from './toolNames.js';

const schema = z.object({
  setKey: z
    .enum(SET_KEY_VALUES)
    .describe(
      `Set key of the set to add cards from: ${SET_KEY_VALUES.map((key) => `${key} (${SET_KEY_NAMES[key]})`).join(', ')}.`,
    ),
  startNumber: z.number().describe('Starting card number in the range (inclusive).'),
  endNumber: z.number().describe('Ending card number in the range (inclusive).'),
});

type PokemonCardRangeAddInput = z.infer<typeof schema>;

export const pokemonCardRangeAddTool = tool(
  async (
    { setKey, startNumber, endNumber }: PokemonCardRangeAddInput,
    config: LangGraphRunnableConfig,
  ): Promise<string> => {
    const context = getToolContext(config);
    const userId = context.userId;
    const service = context.pokemonTcgPocketService;

    if (startNumber > endNumber) {
      return `Start number (${startNumber}) cannot be greater than end number (${endNumber}). Please check your range.`;
    }

    try {
      const cardIds = await service.getCardIdsInRange(setKey, startNumber, endNumber);

      if (cardIds.length === 0) {
        return `No cards found in range ${setKey}-${startNumber.toString().padStart(3, '0')} to ${setKey}-${endNumber.toString().padStart(3, '0')}. Please check that the set key and range are valid.`;
      }

      const expectedCount = endNumber - startNumber + 1;
      if (cardIds.length < expectedCount) {
        const missingCount = expectedCount - cardIds.length;
        return `Found only ${cardIds.length} of ${expectedCount} expected cards in range ${setKey}-${startNumber.toString().padStart(3, '0')} to ${setKey}-${endNumber.toString().padStart(3, '0')}. ${missingCount} cards are missing from this range. Please verify the range contains valid card numbers.`;
      }

      return await service.addMultipleCardsToCollection(cardIds, userId);
    } catch (error) {
      return `Error adding cards from range ${setKey}-${startNumber.toString().padStart(3, '0')} to ${setKey}-${endNumber.toString().padStart(3, '0')}: ${error instanceof Error ? error.message : 'Unknown error occurred'}`;
    }
  },
  {
    name: 'pokemonCardRangeAdd',
    description:
      'Bulk add consecutive Pokémon TCG Pocket cards from a specific set to the collection of the user who wrote the last message in the chat. ' +
      'Provide the set key and inclusive range (startNumber to endNumber) to add multiple cards efficiently. ' +
      "This tool will add ALL cards in the specified range to the user's collection, creating new ownership records for missing cards and updating NOT_NEEDED cards to OWNED status. " +
      'Use this when users want to add many consecutive cards at once (e.g., "add cards 1-50 from set A1"). ' +
      `For single cards or non-consecutive selections, use the regular ${POKEMON_CARD_ADD_TOOL_NAME} tool instead. ` +
      'Returns detailed feedback including which cards were added and updated collection statistics.',
    schema,
  },
);
