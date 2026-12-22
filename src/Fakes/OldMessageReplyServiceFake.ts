import { MessageWithUser } from '../Repositories/Types.js';

export class OldMessageReplyServiceFake {
  public replyCallArgs: MessageWithUser[][] = [];

  async reply(oldMessages: MessageWithUser[]): Promise<void> {
    this.replyCallArgs.push(oldMessages);
    return Promise.resolve();
  }

  reset(): void {
    this.replyCallArgs = [];
  }
}
