import { tool } from '@langchain/core/tools';
import { LangGraphRunnableConfig } from '@langchain/langgraph';
import * as z from 'zod';

import { getToolContext } from '../ChatGptAgentService.js';
import { OwnershipStatus } from '../generated/prisma/enums.js';
import {
  SET_KEY_VALUES,
  SET_KEY_NAMES,
  BOOSTER_VALUES,
  RARITY_SYMBOLS,
} from '../PokemonTcgPocket/PokemonTcgPocketService.js';
import {
  POKEMON_CARD_ADD_TOOL_DESCRIPTION,
  CARD_ID_MISMATCH_MESSAGE,
  CARD_EXISTS_BUT_NO_MATCH_MESSAGE,
  OPERATION_RESULT_MESSAGE,
  NO_CARDS_IN_DB_MESSAGE,
  MULTIPLE_MATCHES_MESSAGE,
  NO_MATCHING_CARDS_IN_COLLECTION_MESSAGE,
  NO_MATCHING_MISSING_CARDS_MESSAGE,
  OWNED_CARDS_CANNOT_BE_MARKED_AS_NOT_NEEDED_MESSAGE,
} from '../PokemonTcgPocket/texts.js';
import { POKEMON_CARD_ADD_TOOL_NAME } from './toolNames.js';

const schema = z.object({
  card: z
    .string()
    .nullish()
    .describe(
      'Card name or ID in format {set-key}-{three digit number}, e.g. A1-003. If it matches the ID pattern, it will be treated as an ID; otherwise, as a card name. Pass value null instead of a string if you know neither name nor ID.',
    ),
  setKey: z
    .enum(SET_KEY_VALUES)
    .nullish()
    .describe(
      `Set key to filter by: ${SET_KEY_VALUES.map((key) => `${key} (${SET_KEY_NAMES[key]})`).join(', ')}. Pass value null instead of a string unless the user specifically asks you to filter by a set.`,
    ),
  booster: z
    .enum(BOOSTER_VALUES)
    .nullish()
    .describe(
      'Booster to filter by. Pass value null instead of a string unless you are very sure about the booster name.',
    ),
  rarity: z
    .enum([...RARITY_SYMBOLS] as [string, ...string[]])
    .nullish()
    .describe(
      `Card rarity symbol to filter by: ${RARITY_SYMBOLS.join(', ')}. Must use ♢ instead of ♦️, ☆ instead of ⭐️, ✸ instead of ✴️, and ♛ instead of 👑. Pass value null instead of a string unless you are very sure about the rarity.`,
    ),
  operation: z
    .enum(['add', 'remove', 'mark-as-not-needed'])
    .describe(
      'Operation to perform: "add" to add cards to collection (marks as owned), "remove" to remove cards from collection, or "mark-as-not-needed" to mark cards as not needed (excluded from probability calculations).',
    ),
  bulkOperation: z
    .boolean()
    .describe(
      'Whether to perform the operation on multiple cards with the exact same parameters in one tool call. Only pass true if the user specifically requested to operate on multiple cards with the exact same parameters (including name and/or ID). If false, the call will only operate on one card and ask for clarification if multiple cards match the criteria – this is usually what the user wants.',
    ),
});

type PokemonCardAddInput = z.infer<typeof schema>;

export const pokemonCardAddTool = tool(
  async (
    { card, setKey, booster, rarity, operation, bulkOperation }: PokemonCardAddInput,
    config: LangGraphRunnableConfig,
  ): Promise<string> => {
    const context = getToolContext(config);
    const userId = context.userId;
    const service = context.pokemonTcgPocketService;

    const { idInfo, cardName } = service.parseCardIdentifier(card);

    if (idInfo?.setKey && setKey && idInfo.setKey !== setKey) {
      return CARD_ID_MISMATCH_MESSAGE;
    }

    let ownershipFilter: string | undefined;
    if (operation === 'mark-as-not-needed') {
      ownershipFilter = 'missing';
    }

    const searchParams = service.buildSearchParams(
      cardName ?? null,
      setKey ?? null,
      booster ?? null,
      rarity ?? null,
      idInfo,
      userId,
      ownershipFilter,
    );

    const { cards, idOnlyCards } = await service.searchCardsWithFallback(searchParams, idInfo);

    if (cards.length === 0) {
      if (idOnlyCards && idOnlyCards.length > 0) {
        const cardDetails = await service.formatCardsAsCsv(idOnlyCards, userId);
        return (
          CARD_EXISTS_BUT_NO_MATCH_MESSAGE(idInfo!.setKey, idInfo!.cardNumber, cardDetails) +
          OPERATION_RESULT_MESSAGE(operation)
        );
      }

      return NO_CARDS_IN_DB_MESSAGE(operation);
    }

    function eligibleForOperation(candidate: (typeof cards)[number]) {
      const status = candidate.ownership.find((owner) => owner.userId === userId)?.status;
      switch (operation) {
        case 'add':
          return status !== OwnershipStatus.OWNED;
        case 'remove':
          return status !== undefined;
        default:
          return true;
      }
    }
    const filteredCards = cards.filter(eligibleForOperation);
    if (filteredCards.length === 0) {
      const displayName = await service.getDisplayName(userId);
      const cardDetails = await service.formatCardsAsCsv(cards, userId);
      if (operation === 'add') {
        return NO_MATCHING_MISSING_CARDS_MESSAGE(displayName, cardDetails);
      } else if (operation === 'remove') {
        return NO_MATCHING_CARDS_IN_COLLECTION_MESSAGE(displayName, cardDetails);
      }
      return NO_CARDS_IN_DB_MESSAGE(operation);
    }

    if (!bulkOperation && filteredCards.length > 1) {
      return MULTIPLE_MATCHES_MESSAGE(await service.formatCardsAsCsv(filteredCards, userId));
    }

    if (operation === 'mark-as-not-needed') {
      const displayName = await service.getDisplayName(userId);
      const ownedCards = filteredCards.filter((candidateCard) =>
        candidateCard.ownership.some(
          (ownership) => ownership.userId === userId && ownership.status === OwnershipStatus.OWNED,
        ),
      );

      if (ownedCards.length > 0) {
        const cardDetails = await service.formatCardsAsCsv(ownedCards, userId);
        return OWNED_CARDS_CANNOT_BE_MARKED_AS_NOT_NEEDED_MESSAGE(displayName, cardDetails);
      }
    }

    return service.processCards(filteredCards, userId, operation, bulkOperation);
  },
  {
    name: POKEMON_CARD_ADD_TOOL_NAME,
    description: POKEMON_CARD_ADD_TOOL_DESCRIPTION,
    schema,
  },
);
