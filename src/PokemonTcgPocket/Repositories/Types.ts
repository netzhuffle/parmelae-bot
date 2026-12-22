import {
  PokemonCardDefaultArgs,
  PokemonCardGetPayload,
} from '../../generated/prisma/models/PokemonCard.js';

const POKEMON_CARD_WITH_RELATIONS = {
  include: {
    set: true,
    boosters: true,
    ownership: {
      include: {
        user: true,
      },
    },
  },
} satisfies PokemonCardDefaultArgs;

export type PokemonCardWithRelations = PokemonCardGetPayload<typeof POKEMON_CARD_WITH_RELATIONS>;
