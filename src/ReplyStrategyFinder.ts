import { injectable } from 'inversify';

import { BotMentionReplyStrategy } from './ReplyStrategies/ BotMentionReplyStrategy.js';
import { CommandReplyStrategy } from './ReplyStrategies/CommandReplyStrategy.js';
import { CommentReplyStrategy } from './ReplyStrategies/CommentReplyStrategy.js';
import { MessageRepetitionReplyStrategy } from './ReplyStrategies/MessageRepetitionReplyStrategy.js';
import { NewMembersReplyStrategy } from './ReplyStrategies/NewMembersReplyStrategy.js';
import { NicknameReplyStrategy } from './ReplyStrategies/NicknameReplyStrategy.js';
import { NullReplyStrategy } from './ReplyStrategies/NullReplyStrategy.js';
import { RandomizedGeneratedReplyStrategy } from './ReplyStrategies/RandomizedGeneratedReplyStrategy.js';
import { RandomizedStickerReplyStrategy } from './ReplyStrategies/RandomizedStickerReplyStrategy.js';
import { StickerIdReplyStrategy } from './ReplyStrategies/StickerIdReplyStrategy.js';
import { ReplyStrategy } from './ReplyStrategy.js';
import { TelegramMessageWithRelations } from './Repositories/Types.js';

@injectable()
export class ReplyStrategyFinder {
  private readonly strategies: readonly ReplyStrategy[];

  constructor(
    stickerIdReplyStrategy: StickerIdReplyStrategy,
    newMembersReplyStrategy: NewMembersReplyStrategy,
    commentReplyStrategy: CommentReplyStrategy,
    commandReplyStrategy: CommandReplyStrategy,
    botMentionReplyStrategy: BotMentionReplyStrategy,
    messageRepetitionReplyStrategy: MessageRepetitionReplyStrategy,
    nicknameReplyStrategy: NicknameReplyStrategy,
    randomizedGeneratedReplyStrategy: RandomizedGeneratedReplyStrategy,
    randomizedStickerReplyStrategy: RandomizedStickerReplyStrategy,
    nullReplyStrategy: NullReplyStrategy,
  ) {
    this.strategies = [
      stickerIdReplyStrategy,
      newMembersReplyStrategy,
      commentReplyStrategy,
      commandReplyStrategy,
      botMentionReplyStrategy,
      messageRepetitionReplyStrategy,
      nicknameReplyStrategy,
      randomizedGeneratedReplyStrategy,
      randomizedStickerReplyStrategy,
      nullReplyStrategy,
    ];
  }

  /**
   * Returns the strategy to handle the given message.
   *
   * Will try every strategy in order until one likes to handle it.
   */
  getHandlingStrategy(message: TelegramMessageWithRelations): ReplyStrategy {
    for (const strategy of this.strategies) {
      if (strategy.willHandle(message)) {
        return strategy;
      }
    }

    throw new Error('There must be a strategy to handle a message');
  }
}
