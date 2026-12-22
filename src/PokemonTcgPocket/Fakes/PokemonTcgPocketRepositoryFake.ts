import { Rarity, OwnershipStatus } from '../../generated/prisma/enums.js';
import { PokemonBoosterModel } from '../../generated/prisma/models/PokemonBooster.js';
import { PokemonCardModel } from '../../generated/prisma/models/PokemonCard.js';
import { PokemonSetModel } from '../../generated/prisma/models/PokemonSet.js';
import {
  type CardRepository,
  OwnershipFilter,
  CardOwnershipStatus,
} from '../PokemonTcgPocketService.js';
import { convertToCardOwnershipStatus } from '../Repositories/PokemonTcgPocketRepository.js';
import { PokemonCardWithRelations } from '../Repositories/Types.js';

export class PokemonTcgPocketRepositoryFake implements CardRepository {
  private sets = new Map<string, PokemonSetModel>();
  private boosters = new Map<string, PokemonBoosterModel>();
  private cards = new Map<string, PokemonCardModel>();
  private cardBoosters = new Map<number, Set<number>>();
  private cardOwners = new Map<number, Set<bigint>>();
  private cardOwnershipStatus = new Map<string, OwnershipStatus>();
  private nextId = 1;
  private idOnlyCards = new Set<number>();

  retrieveSetByKey(key: string): Promise<PokemonSetModel | null> {
    return Promise.resolve(this.sets.get(key) ?? null);
  }

  retrieveBoosterByNameAndSetKey(
    name: string,
    setKey: string,
  ): Promise<PokemonBoosterModel | null> {
    const set = this.sets.get(setKey);
    if (!set) return Promise.resolve(null);

    return Promise.resolve(this.boosters.get(`${set.id}_${name}`) ?? null);
  }

  private getCardKey(setKey: string, number: number): string {
    return `${setKey}_${number}`;
  }

  retrieveCardByNumberAndSetKey(number: number, setKey: string): Promise<PokemonCardModel | null> {
    const set = this.sets.get(setKey);
    if (!set) return Promise.resolve(null);

    return Promise.resolve(this.cards.get(this.getCardKey(setKey, number)) ?? null);
  }

  createSet(key: string, name: string): Promise<PokemonSetModel> {
    const set: PokemonSetModel = {
      id: this.nextId++,
      key,
      name,
    };
    this.sets.set(key, set);
    return Promise.resolve(set);
  }

  createBooster(name: string, setKey: string): Promise<PokemonBoosterModel> {
    const set = this.sets.get(setKey);
    if (!set) {
      throw new Error(`Set ${setKey} not found`);
    }

    const booster: PokemonBoosterModel = {
      id: this.nextId++,
      name,
      setId: set.id,
    };
    this.boosters.set(`${set.id}_${name}`, booster);
    return Promise.resolve(booster);
  }

  createCard({
    name,
    setKey,
    number,
    rarity,
    boosterNames,
    isSixPackOnly,
    godPackBoosterId,
  }: {
    name: string;
    setKey: string;
    number: number;
    rarity: Rarity | null;
    boosterNames: string[];
    isSixPackOnly: boolean;
    godPackBoosterId?: number;
  }): Promise<PokemonCardModel> {
    const set = this.sets.get(setKey);
    if (!set) {
      throw new Error(`Set ${setKey} not found`);
    }

    const card: PokemonCardModel = {
      id: this.nextId++,
      name,
      setId: set.id,
      number,
      rarity,
      isSixPackOnly,
      godPackBoosterId: godPackBoosterId ?? null,
    };
    this.cards.set(this.getCardKey(setKey, number), card);

    const boosterIds = new Set<number>();
    for (const boosterName of boosterNames) {
      const booster = this.boosters.get(`${set.id}_${boosterName}`);
      if (booster) {
        boosterIds.add(booster.id);
      }
    }
    this.cardBoosters.set(card.id, boosterIds);

    return Promise.resolve(card);
  }

  async createIdOnlyCard(
    name: string,
    setKey: string,
    number: number,
    rarity: Rarity | null,
    boosterNames: string[],
  ): Promise<PokemonCardModel> {
    const card = await this.createCard({
      name,
      setKey,
      number,
      rarity,
      boosterNames,
      isSixPackOnly: false,
    });
    this.idOnlyCards.add(card.id);
    return card;
  }

  searchCards = async (searchCriteria?: {
    cardName?: string;
    setName?: string;
    booster?: string;
    rarity?: Rarity;
    setKey?: string;
    cardNumber?: number;
    userId?: bigint;
    ownershipFilter?: OwnershipFilter;
  }): Promise<PokemonCardWithRelations[]> => {
    let cards = Array.from(this.cards.values());

    const hasOtherCriteria =
      searchCriteria?.cardName !== undefined ||
      searchCriteria?.setName !== undefined ||
      searchCriteria?.booster !== undefined ||
      searchCriteria?.rarity !== undefined;

    if (searchCriteria?.cardNumber !== undefined && searchCriteria.setKey !== undefined) {
      const setKey = searchCriteria.setKey;
      const cardNumber = searchCriteria.cardNumber;
      const found = this.cards.get(this.getCardKey(setKey, cardNumber));
      cards = found ? [found] : [];
    }

    if (hasOtherCriteria) {
      cards = cards.filter((card) => !this.idOnlyCards.has(card.id));
    }

    const searchName = searchCriteria?.cardName;
    if (searchName) {
      cards = cards.filter((card) => card.name.toLowerCase().includes(searchName.toLowerCase()));
    }

    if (searchCriteria?.userId !== undefined) {
      const userId = searchCriteria.userId;
      if (searchCriteria.ownershipFilter === 'owned') {
        cards = cards.filter((card) => {
          const owners = this.cardOwners.get(card.id);
          if (!owners?.has(userId)) return false;
          const statusKey = `${card.id}_${userId}`;
          const status = this.cardOwnershipStatus.get(statusKey);
          return status === OwnershipStatus.OWNED;
        });
      } else if (searchCriteria.ownershipFilter === 'missing') {
        cards = cards.filter((card) => {
          const owners = this.cardOwners.get(card.id);
          return !owners?.has(userId);
        });
      } else if (searchCriteria.ownershipFilter === 'not_needed') {
        cards = cards.filter((card) => {
          const owners = this.cardOwners.get(card.id);
          if (!owners?.has(userId)) return false;
          const statusKey = `${card.id}_${userId}`;
          const status = this.cardOwnershipStatus.get(statusKey);
          return status === OwnershipStatus.NOT_NEEDED;
        });
      }
    }

    return Promise.resolve(
      cards.map((card) => {
        const set = Array.from(this.sets.values()).find((s) => s.id === card.setId);
        if (!set) throw new Error(`Set ${card.setId} not found`);
        const boosters = this.getCardBoosters(card.id);
        const ownership = Array.from(this.cardOwners.get(card.id) ?? []).map((userId) => {
          const statusKey = `${card.id}_${userId}`;
          const ownershipStatus = this.cardOwnershipStatus.get(statusKey) ?? OwnershipStatus.OWNED;
          return {
            id: this.nextId++,
            cardId: card.id,
            userId: userId,
            status: ownershipStatus,
            createdAt: new Date(),
            updatedAt: new Date(),
            user: {
              id: userId,
              isBot: false,
              firstName: 'Test' + userId,
              lastName: null,
              username: Number(userId) % 2 === 0 ? null : 'test' + userId,
              languageCode: null,
            },
          };
        });
        return {
          id: card.id,
          name: card.name,
          setId: card.setId,
          number: card.number,
          rarity: card.rarity,
          isSixPackOnly: card.isSixPackOnly,
          godPackBoosterId: card.godPackBoosterId,
          set,
          boosters,
          ownership,
        };
      }),
    );
  };

  addCardToCollection(
    cardId: number,
    userId: bigint,
    status: OwnershipStatus = OwnershipStatus.OWNED,
  ): Promise<PokemonCardWithRelations> {
    const card = this.findCardById(cardId);
    if (!card) {
      throw new Error(`Card ${cardId} not found`);
    }

    let owners = this.cardOwners.get(cardId);
    if (!owners) {
      owners = new Set<bigint>();
      this.cardOwners.set(cardId, owners);
    }
    owners.add(userId);

    const statusKey = `${cardId}_${userId}`;
    this.cardOwnershipStatus.set(statusKey, status);

    const set = Array.from(this.sets.values()).find((s) => s.id === card.setId)!;
    const boosters = this.getCardBoosters(card.id);
    const ownership = Array.from(owners).map((ownerId) => {
      const ownerStatusKey = `${card.id}_${ownerId}`;
      const ownershipStatus = this.cardOwnershipStatus.get(ownerStatusKey) ?? OwnershipStatus.OWNED;
      return {
        id: this.nextId++,
        cardId: card.id,
        userId: ownerId,
        status: ownershipStatus,
        createdAt: new Date(),
        updatedAt: new Date(),
        user: {
          id: ownerId,
          isBot: false,
          firstName: 'Test' + ownerId,
          lastName: null,
          username: Number(ownerId) % 2 === 0 ? null : 'test' + ownerId,
          languageCode: null,
        },
      };
    });

    return Promise.resolve({
      ...card,
      set,
      boosters,
      ownership,
    });
  }

  getCardIdsInRange(setKey: string, startNumber: number, endNumber: number): Promise<number[]> {
    const cards = Array.from(this.cards.values());
    const set = Array.from(this.sets.values()).find((s) => s.key === setKey);

    if (!set) {
      return Promise.resolve([]);
    }

    const filteredCards = cards.filter((card) => {
      if (card.setId !== set.id) return false;

      if (card.number < startNumber || card.number > endNumber) return false;

      return true;
    });

    const cardIds = filteredCards.toSorted((a, b) => a.number - b.number).map((card) => card.id);

    return Promise.resolve(cardIds);
  }

  /** Adds multiple cards to a user's collection in bulk with upsert logic */
  addMultipleCardsToCollection(
    cardIds: number[],
    userId: bigint,
  ): Promise<PokemonCardWithRelations[]> {
    const result: PokemonCardWithRelations[] = [];

    for (const cardId of cardIds) {
      const card = this.findCardById(cardId);
      if (!card) {
        continue;
      }

      let owners = this.cardOwners.get(cardId);
      if (!owners) {
        owners = new Set<bigint>();
        this.cardOwners.set(cardId, owners);
      }

      owners.add(userId);
      const statusKey = `${cardId}_${userId}`;
      this.cardOwnershipStatus.set(statusKey, OwnershipStatus.OWNED);

      const set = Array.from(this.sets.values()).find((s) => s.id === card.setId)!;
      const boosters = this.getCardBoosters(card.id);
      const ownership = Array.from(owners).map((ownerId) => {
        const ownerStatusKey = `${card.id}_${ownerId}`;
        const ownershipStatus =
          this.cardOwnershipStatus.get(ownerStatusKey) ?? OwnershipStatus.OWNED;
        return {
          id: this.nextId++,
          cardId: card.id,
          userId: ownerId,
          status: ownershipStatus,
          createdAt: new Date(),
          updatedAt: new Date(),
          user: {
            id: ownerId,
            isBot: false,
            firstName: 'Test' + ownerId,
            lastName: null,
            username: Number(ownerId) % 2 === 0 ? null : 'test' + ownerId,
            languageCode: null,
          },
        };
      });

      result.push({
        ...card,
        set,
        boosters,
        ownership,
      });
    }

    return Promise.resolve(
      result.toSorted((a, b) => a.set.key.localeCompare(b.set.key) || a.number - b.number),
    );
  }

  removeCardFromCollection(cardId: number, userId: bigint): Promise<PokemonCardWithRelations> {
    const card = this.findCardById(cardId);
    if (!card) {
      throw new Error(`Card ${cardId} not found`);
    }

    const owners = this.cardOwners.get(cardId);
    if (owners) {
      owners.delete(userId);
    }

    const set = Array.from(this.sets.values()).find((s) => s.id === card.setId)!;
    const boosters = this.getCardBoosters(card.id);
    const ownership = Array.from(owners ?? []).map((ownerId) => {
      const statusKey = `${card.id}_${ownerId}`;
      const ownershipStatus = this.cardOwnershipStatus.get(statusKey) ?? OwnershipStatus.OWNED;
      return {
        id: this.nextId++,
        cardId: card.id,
        userId: ownerId,
        status: ownershipStatus,
        createdAt: new Date(),
        updatedAt: new Date(),
        user: {
          id: ownerId,
          isBot: false,
          firstName: 'Test' + ownerId,
          lastName: null,
          username: Number(ownerId) % 2 === 0 ? null : 'test' + ownerId,
          languageCode: null,
        },
      };
    });

    return Promise.resolve({
      ...card,
      set,
      boosters,
      ownership,
    });
  }

  getCardBoosters(cardId: number): PokemonBoosterModel[] {
    const boosterIds = this.cardBoosters.get(cardId) ?? new Set<number>();
    return Array.from(this.boosters.values()).filter((b) => boosterIds.has(b.id));
  }

  getAllSets(): PokemonSetModel[] {
    return Array.from(this.sets.values());
  }

  getAllBoosters(): PokemonBoosterModel[] {
    return Array.from(this.boosters.values());
  }

  getAllCards(): PokemonCardModel[] {
    return Array.from(this.cards.values());
  }

  private findCardById(cardId: number): PokemonCardModel | undefined {
    return Array.from(this.cards.values()).find((c) => c.id === cardId);
  }

  retrieveUserNames(userId: bigint): Promise<{
    username: string | null;
    firstName: string;
  }> {
    return Promise.resolve({
      username: Number(userId) % 2 === 0 ? null : 'test' + userId,
      firstName: 'Test' + userId,
    });
  }

  clear(): void {
    this.sets.clear();
    this.boosters.clear();
    this.cards.clear();
    this.cardBoosters.clear();
    this.cardOwners.clear();
    this.cardOwnershipStatus.clear();
    this.idOnlyCards.clear();
    this.nextId = 1;
  }

  retrieveCollectionStats(userId: bigint): Promise<{
    sets: {
      set: PokemonSetModel;
      cards: {
        card: PokemonCardModel;
        ownershipStatus: CardOwnershipStatus;
      }[];
      boosters: {
        booster: PokemonBoosterModel;
        cards: {
          card: PokemonCardModel;
          ownershipStatus: CardOwnershipStatus;
        }[];
      }[];
    }[];
  }> {
    const sets = Array.from(this.sets.values());
    const result = {
      sets: sets.map((set) => {
        const setCards = Array.from(this.cards.values()).filter((card) => card.setId === set.id);
        const setBoosterIds = new Set<number>();
        setCards.forEach((card) => {
          const boosterIds = this.cardBoosters.get(card.id);
          if (boosterIds) {
            boosterIds.forEach((id) => setBoosterIds.add(id));
          }
        });
        const setBoosters = Array.from(this.boosters.values()).filter((booster) =>
          setBoosterIds.has(booster.id),
        );

        return {
          set,
          cards: setCards.map((card) => {
            const hasOwnership = (this.cardOwners.get(card.id) ?? new Set()).has(userId);
            const statusKey = `${card.id}_${userId}`;
            const dbOwnershipStatus = hasOwnership
              ? (this.cardOwnershipStatus.get(statusKey) ?? OwnershipStatus.OWNED)
              : null;
            return {
              card,
              ownershipStatus: convertToCardOwnershipStatus(dbOwnershipStatus),
            };
          }),
          boosters: setBoosters.map((booster) => ({
            booster,
            cards: setCards
              .filter((card) => this.cardBoosters.get(card.id)?.has(booster.id) ?? false)
              .map((card) => {
                const hasOwnership = (this.cardOwners.get(card.id) ?? new Set()).has(userId);
                const statusKey = `${card.id}_${userId}`;
                const dbOwnershipStatus = hasOwnership
                  ? (this.cardOwnershipStatus.get(statusKey) ?? OwnershipStatus.OWNED)
                  : null;
                return {
                  card,
                  ownershipStatus: convertToCardOwnershipStatus(dbOwnershipStatus),
                };
              }),
          })),
        };
      }),
    };

    return Promise.resolve(result);
  }

  private countsByRarity = new Map<string, number>();
  private countsIncludingSixPackOnly = new Map<Rarity, number>();
  public countGodPackEligibleByBoosterReturnValue = 0;

  setCountByRarity(rarity: Rarity, isSixPackOnly: boolean, count: number): void {
    const key = `${rarity}_${isSixPackOnly}`;
    this.countsByRarity.set(key, count);
  }

  setCountIncludingSixPackOnly(rarity: Rarity, count: number): void {
    this.countsIncludingSixPackOnly.set(rarity, count);
  }

  async countByBoosterAndRarity(
    _boosterId: number,
    rarity: Rarity,
    isSixPackOnly: boolean,
  ): Promise<number> {
    const key = `${rarity}_${isSixPackOnly}`;
    return Promise.resolve(this.countsByRarity.get(key) ?? 0);
  }

  async countByRarityIncludingSixPackOnly(_boosterId: number, rarity: Rarity): Promise<number> {
    return Promise.resolve(this.countsIncludingSixPackOnly.get(rarity) ?? 0);
  }

  async countGodPackEligibleByBooster(
    _boosterId: number,
    _godPackRarities: ReadonlySet<Rarity>,
  ): Promise<number> {
    return Promise.resolve(this.countGodPackEligibleByBoosterReturnValue);
  }

  reset(): void {
    this.sets.clear();
    this.boosters.clear();
    this.cards.clear();
    this.cardBoosters.clear();
    this.nextId = 1;
    this.countsByRarity.clear();
    this.countsIncludingSixPackOnly.clear();
    this.countGodPackEligibleByBoosterReturnValue = 0;
  }
}
