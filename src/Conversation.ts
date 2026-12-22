import { BaseMessage } from '@langchain/core/messages';

export class Conversation {
  constructor(public readonly messages: BaseMessage[]) {}
}
