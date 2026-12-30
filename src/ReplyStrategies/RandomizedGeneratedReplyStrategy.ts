import { injectable } from 'inversify';

import { AllowlistedReplyStrategy } from '../AllowlistedReplyStrategy.js';
import { Config } from '../Config.js';
import { GeneratedReplyDelivery } from '../GeneratedReplyDelivery.js';
import { TelegramMessageWithRelations } from '../Repositories/Types.js';

const RANDOM_REPLY_PROBABILITY = 0.02;

/** Picks a message by random chance to reply with the reply generator. */
@injectable()
export class RandomizedGeneratedReplyStrategy extends AllowlistedReplyStrategy {
  constructor(
    private readonly delivery: GeneratedReplyDelivery,
    config: Config,
  ) {
    super(config);
  }

  willHandleAllowlisted(): boolean {
    return Math.random() < RANDOM_REPLY_PROBABILITY;
  }

  handle(message: TelegramMessageWithRelations): Promise<void> {
    return this.delivery.deliver(
      { trigger: message, conversationEndpointId: message.id },
      'INDIRECT',
    );
  }
}
