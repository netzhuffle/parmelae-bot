import { describe, it, beforeAll, expect } from 'bun:test';

import { parseDocument } from 'yaml';

import {
  Card,
  SetData,
  Sets,
  SET_KEY_VALUES,
  SET_KEY_NAMES,
  BOOSTER_VALUES,
  SetKey,
  RARITY_SYMBOLS,
} from './PokemonTcgPocketService.js';

interface YamlImportResult {
  default: Sets;
}

const VALID_RARITY_SYMBOLS = new Set(RARITY_SYMBOLS);

describe('tcgpcards.yaml', () => {
  let sets: Sets;

  beforeAll(async () => {
    const result = (await import('../../resources/tcgpcards.yaml')) as YamlImportResult;
    sets = result.default;
  });

  describe('File structure', () => {
    it('rejects duplicate keys before YAML mapping conversion', async () => {
      const source = await Bun.file(
        new URL('../../resources/tcgpcards.yaml', import.meta.url),
      ).text();
      expect(parseDocument(source).errors).toEqual([]);
    });
    it('should be valid YAML', () => {
      expect(sets).toBeDefined();
      expect(typeof sets).toBe('object');
    });
  });

  describe('Set validation', () => {
    it('should have required fields for each set', () => {
      Object.values(sets).forEach((setData: SetData) => {
        expect(setData.name).toBeDefined();
        expect(typeof setData.name).toBe('string');
        expect(setData.cards).toBeDefined();
        expect(typeof setData.cards).toBe('object');
      });
    });

    it('should have valid booster configurations', () => {
      Object.values(sets).forEach((setData: SetData) => {
        if (setData.boosters === undefined) return;
        if (setData.boosters === null) return;

        expect(Array.isArray(setData.boosters)).toBe(true);
        expect(setData.boosters.length).toBeGreaterThan(0);

        const uniqueBoosters = new Set(setData.boosters);
        expect(uniqueBoosters.size).toBe(setData.boosters.length);

        setData.boosters.forEach((booster: string) => {
          expect(typeof booster).toBe('string');
          expect(booster.length).toBeGreaterThan(0);
        });
      });
    });

    it('should have valid card numbers', () => {
      Object.values(sets).forEach((setData: SetData) => {
        const cardNumbers = Object.keys(setData.cards).map(Number);

        cardNumbers.forEach((number) => {
          expect(Number.isInteger(number)).toBe(true);
          expect(number).toBeGreaterThan(0);
        });

        const uniqueNumbers = new Set(cardNumbers);
        expect(uniqueNumbers.size).toBe(cardNumbers.length);
      });
    });
  });

  describe('Card validation', () => {
    it('should have required fields for each card', () => {
      Object.values(sets).forEach((setData: SetData) => {
        Object.values(setData.cards).forEach((card: Card) => {
          expect(card.name).toBeDefined();
          expect(typeof card.name).toBe('string');
          expect(card.name.length).toBeGreaterThan(0);
        });
      });
    });

    it('should only use "-ex" as a suffix for ex cards', () => {
      Object.values(sets).forEach((setData: SetData) => {
        Object.values(setData.cards).forEach((card: Card) => {
          const exSuffixRegex = /[\s-](?:ex|EX)$/i;
          const match = exSuffixRegex.exec(card.name);

          if (!match) {
            return;
          }

          const suffix = match[0];
          expect(suffix).toBe('-ex');
        });
      });
    });

    it('should have valid rarity symbols', () => {
      Object.values(sets).forEach((setData: SetData) => {
        Object.values(setData.cards).forEach((card: Card) => {
          if (card.rarity) {
            expect(VALID_RARITY_SYMBOLS.has(card.rarity)).toBe(true);
          }
        });
      });
    });

    it('should have correct rarity for ex cards', () => {
      const validExRarities = new Set(['♢♢♢♢', '☆☆', '☆☆☆', '✸✸', '♛']);

      Object.values(sets).forEach((setData: SetData) => {
        Object.values(setData.cards).forEach((card: Card) => {
          if (card.name.endsWith('-ex')) {
            if (card.rarity) {
              expect(validExRarities.has(card.rarity)).toBe(true);
            }
          }
        });
      });
    });

    it('should have ex suffix for specific rarities', () => {
      const exRequiredRarities = new Set(['♢♢♢♢', '✸✸']);

      Object.values(sets).forEach((setData: SetData) => {
        Object.values(setData.cards).forEach((card: Card) => {
          if (card.rarity && exRequiredRarities.has(card.rarity)) {
            expect(card.name.endsWith('-ex')).toBe(true);
          }
        });
      });
    });

    it('should reference valid boosters', () => {
      Object.entries(sets).forEach(([, setData]: [string, SetData]) => {
        const validBoosters = new Set(setData.boosters ?? [setData.name]);

        Object.values(setData.cards).forEach((card: Card) => {
          if (card.boosters === undefined || card.boosters === null) return;

          const boosterList = Array.isArray(card.boosters) ? card.boosters : [card.boosters];

          boosterList.forEach((booster: string) => {
            if (setData.boosters !== null) {
              expect(validBoosters.has(booster)).toBe(true);
            }
          });
        });
      });
    });

    it('should have consistent booster assignments', () => {
      Object.values(sets).forEach((setData: SetData) => {
        if (setData.boosters === null) return;

        Object.values(setData.cards).forEach((card: Card) => {
          if (card.boosters === undefined) return;
          if (card.boosters === null) return;

          const boosterList = Array.isArray(card.boosters) ? card.boosters : [card.boosters];

          const uniqueBoosters = new Set(boosterList);
          expect(uniqueBoosters.size).toBe(boosterList.length);
        });
      });
    });

    it('should have valid isSixPackOnly values', () => {
      Object.values(sets).forEach((setData: SetData) => {
        Object.values(setData.cards).forEach((card: Card) => {
          if ('isSixPackOnly' in card) {
            expect(card.isSixPackOnly).toBe(true);
          }
        });
      });
    });

    it('should restrict isSixPackOnly cards to ☆ or ♢♢♢ rarities', () => {
      Object.values(sets).forEach((setData: SetData) => {
        Object.values(setData.cards).forEach((card: Card) => {
          if (card.isSixPackOnly === true) {
            expect(card.rarity).toBeDefined();
            const allowed = new Set(['☆', '♢♢♢']);
            expect(allowed.has(card.rarity!)).toBe(true);
          }
        });
      });
    });

    it('should not have ONE_SHINY cards in sets with foil cards (FOUR_CARDS_WITH_GUARANTEED_EX)', () => {
      const foilRarities = new Set(['♢✦', '♢♢✦', '♢♢♢✦']);
      const oneShinyRarity = '✸';

      Object.entries(sets).forEach(([setKey, setData]: [string, SetData]) => {
        const hasFoilCards = Object.values(setData.cards).some(
          (card: Card) => card.rarity && foilRarities.has(card.rarity),
        );

        if (hasFoilCards) {
          const hasOneShinyCards = Object.values(setData.cards).some(
            (card: Card) => card.rarity === oneShinyRarity,
          );

          expect(hasOneShinyCards).toBe(false);

          Object.values(setData.cards).forEach((card: Card) => {
            if (card.rarity === oneShinyRarity) {
              throw new Error(
                `Set ${setKey} has foil cards (triggers FOUR_CARDS_WITH_GUARANTEED_EX) but also contains ONE_SHINY card: ${card.name}`,
              );
            }
          });
        }
      });
    });

    it('should not have six-pack-only cards in sets with foil cards (FOUR_CARDS_WITH_GUARANTEED_EX)', () => {
      const foilRarities = new Set(['♢✦', '♢♢✦', '♢♢♢✦']);

      Object.entries(sets).forEach(([setKey, setData]: [string, SetData]) => {
        const hasFoilCards = Object.values(setData.cards).some(
          (card: Card) => card.rarity && foilRarities.has(card.rarity),
        );

        if (hasFoilCards) {
          const hasSixPackOnlyCards = Object.values(setData.cards).some(
            (card: Card) => card.isSixPackOnly === true,
          );

          expect(hasSixPackOnlyCards).toBe(false);

          Object.values(setData.cards).forEach((card: Card) => {
            if (card.isSixPackOnly === true) {
              throw new Error(
                `Set ${setKey} has foil cards (triggers FOUR_CARDS_WITH_GUARANTEED_EX) but also contains six-pack-only card: ${card.name}`,
              );
            }
          });
        }
      });
    });
  });

  describe('godPackBooster validation', () => {
    it('should only be set for crown rarity cards', () => {
      Object.entries(sets).forEach(([, setData]: [string, SetData]) => {
        Object.entries(setData.cards).forEach(([, card]: [string, Card]) => {
          if (card.godPackBooster !== undefined) {
            expect(card.rarity).toBe('♛');
          }
        });
      });
    });

    it('should always be set for all crown rarity cards', () => {
      Object.entries(sets).forEach(([, setData]: [string, SetData]) => {
        Object.entries(setData.cards).forEach(([, card]: [string, Card]) => {
          if (card.rarity === '♛') {
            const cardBoosters =
              card.boosters === undefined || card.boosters === null
                ? (setData.boosters ?? [setData.name])
                : Array.isArray(card.boosters)
                  ? card.boosters
                  : [card.boosters];

            if (cardBoosters.length > 1) {
              expect(card.godPackBooster).toBeDefined();
              expect(typeof card.godPackBooster).toBe('string');
              expect(card.godPackBooster!.length).toBeGreaterThan(0);
            }
          }
        });
      });
    });

    it('should reference a valid booster from the same set', () => {
      Object.entries(sets).forEach(([, setData]: [string, SetData]) => {
        const validBoosters = new Set(setData.boosters ?? [setData.name]);

        Object.entries(setData.cards).forEach(([, card]: [string, Card]) => {
          if (card.godPackBooster !== undefined) {
            expect(validBoosters.has(card.godPackBooster)).toBe(true);
          }
        });
      });
    });

    it('should reference a booster that the card belongs to', () => {
      Object.entries(sets).forEach(([, setData]: [string, SetData]) => {
        Object.entries(setData.cards).forEach(([, card]: [string, Card]) => {
          if (card.godPackBooster !== undefined) {
            const cardBoosters =
              card.boosters === undefined || card.boosters === null
                ? (setData.boosters ?? [setData.name])
                : Array.isArray(card.boosters)
                  ? card.boosters
                  : [card.boosters];

            expect(cardBoosters).toContain(card.godPackBooster);
          }
        });
      });
    });

    it('should only be set when card is in multiple boosters', () => {
      Object.entries(sets).forEach(([, setData]: [string, SetData]) => {
        Object.entries(setData.cards).forEach(([, card]: [string, Card]) => {
          if (card.godPackBooster !== undefined) {
            const cardBoosters =
              card.boosters === undefined || card.boosters === null
                ? (setData.boosters ?? [setData.name])
                : Array.isArray(card.boosters)
                  ? card.boosters
                  : [card.boosters];

            expect(cardBoosters.length).toBeGreaterThan(1);
          }
        });
      });
    });

    it('should not be set when card is only in one booster', () => {
      Object.entries(sets).forEach(([, setData]: [string, SetData]) => {
        Object.entries(setData.cards).forEach(([, card]: [string, Card]) => {
          const cardBoosters =
            card.boosters === undefined || card.boosters === null
              ? (setData.boosters ?? [setData.name])
              : Array.isArray(card.boosters)
                ? card.boosters
                : [card.boosters];

          if (cardBoosters.length <= 1) {
            expect(card.godPackBooster).toBeUndefined();
          }
        });
      });
    });
  });

  describe('Service and YAML consistency', () => {
    it('should have matching set keys, names, and booster names between service and YAML', () => {
      const yamlSetKeys = new Set(Object.keys(sets));

      const yamlSetNames = new Set(Object.values(sets).map((set) => set.name));

      const yamlBoosterNames = new Set(
        Object.values(sets).flatMap((set) =>
          set.boosters === null ? [] : (set.boosters ?? [set.name]),
        ),
      );

      yamlSetKeys.forEach((key) => {
        expect(SET_KEY_VALUES).toContain(key as SetKey);
      });

      SET_KEY_VALUES.forEach((key) => {
        expect(yamlSetKeys.has(key)).toBe(true);
      });

      yamlSetNames.forEach((name) => {
        expect(Object.values(SET_KEY_NAMES)).toContain(name);
      });

      Object.values(SET_KEY_NAMES).forEach((name) => {
        expect(yamlSetNames.has(name)).toBe(true);
      });

      yamlBoosterNames.forEach((name) => {
        expect(BOOSTER_VALUES).toContain(name as (typeof BOOSTER_VALUES)[number]);
      });

      BOOSTER_VALUES.forEach((name) => {
        expect(yamlBoosterNames.has(name)).toBe(true);
      });
    });

    it('should have matching set names for each set key between service and YAML', () => {
      Object.entries(sets).forEach(([key, setData]) => {
        const serviceName = SET_KEY_NAMES[key as SetKey];
        expect(serviceName).toBe(setData.name);
      });

      SET_KEY_VALUES.forEach((key) => {
        const yamlSetData = sets[key];
        expect(yamlSetData).toBeDefined();
        const yamlName = yamlSetData.name;
        expect(SET_KEY_NAMES[key]).toBe(yamlName);
      });
    });
  });
});
