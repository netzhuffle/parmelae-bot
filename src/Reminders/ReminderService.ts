import type { PrismaClient } from '../generated/prisma/client.js';
import { ReminderRepository } from './ReminderRepository.js';

const RECEIPT_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_TIMER_DELAY_MS = 2 ** 31 - 1;

interface ReminderClock {
  now(): number;
  schedule(start: () => void, delay: number): void;
  run(task: Promise<unknown>): void;
}

interface ReminderRequest {
  chatId: bigint;
  fromId: bigint;
  telegramMessageId: number;
  seconds: number;
  text: string;
}

interface ScheduledReminder {
  id: number;
  sendAt: Date;
  created: boolean;
}

export class InvalidReminder extends Error {}

export class ReminderService {
  private readonly repository: ReminderRepository;
  private readonly scheduling = new Map<string, Promise<ScheduledReminder>>();
  private readonly pendingDeliveries = new Set<number>();
  private cleanupScheduled = false;

  constructor(
    prisma: PrismaClient,
    private readonly clock: ReminderClock,
    private readonly deliver: (text: string, chatId: bigint) => Promise<unknown>,
  ) {
    this.repository = new ReminderRepository(prisma);
  }

  checkStartup(): Promise<void> {
    return this.repository.checkStartup();
  }

  async recover(): Promise<void> {
    const now = this.clock.now();
    const pending = await this.repository.recoverPending(new Date(now));
    await this.pruneReceipts(now);
    for (const { id, sendAt } of pending) {
      this.armDelivery(id, sendAt);
    }
  }

  async schedule({
    chatId,
    fromId,
    telegramMessageId,
    seconds,
    text,
  }: ReminderRequest): Promise<ScheduledReminder> {
    const message = text.trim();
    const now = this.clock.now();
    const deadline = new Date(now + seconds * 1000);

    if (!Number.isSafeInteger(seconds) || seconds <= 0 || !message) {
      throw new InvalidReminder(
        'A reminder needs a positive delay in whole seconds and nonempty text.',
      );
    }
    if (!Number.isFinite(deadline.getTime())) {
      throw new InvalidReminder('The reminder delay is too long. Choose an earlier deadline.');
    }

    const key = JSON.stringify([chatId.toString(), telegramMessageId, seconds, message]);
    const pending = this.scheduling.get(key);
    if (pending) return { ...(await pending), created: false };

    const operation = this.repository
      .reserve(
        { chatId, telegramMessageId, seconds: BigInt(seconds), text: message },
        fromId,
        deadline,
        new Date(now - RECEIPT_RETENTION_MS),
      )
      .then(({ id, sendAt, created, scheduledMessage }) => {
        if (scheduledMessage) this.armDelivery(scheduledMessage.id, scheduledMessage.sendAt);
        return { id, sendAt, created };
      })
      .finally(() => this.scheduling.delete(key));
    this.scheduling.set(key, operation);
    return operation;
  }

  claimAnnouncement(id: number): Promise<boolean> {
    return this.repository.claimAnnouncement(id, new Date(this.clock.now() - RECEIPT_RETENTION_MS));
  }

  releaseAnnouncement(id: number): Promise<void> {
    return this.repository.releaseAnnouncement(id);
  }

  private armDelivery(id: number, sendAt: Date): void {
    if (this.pendingDeliveries.has(id)) return;
    this.pendingDeliveries.add(id);

    const start = () => {
      const delay = sendAt.getTime() - this.clock.now();
      if (delay > 0) {
        this.clock.schedule(start, Math.min(delay, MAX_TIMER_DELAY_MS));
      } else {
        this.clock.run(this.deliverPending(id).finally(() => this.pendingDeliveries.delete(id)));
      }
    };
    start();
  }

  private async deliverPending(id: number): Promise<void> {
    const message = await this.repository.pendingMessage(id);
    if (!message) return;

    await this.deliver(message.text, message.chatId);
    const deliveredAt = new Date(this.clock.now());
    if (await this.repository.completeDelivery(id, deliveredAt)) {
      this.armCleanup(deliveredAt);
    }
  }

  private armCleanup(deliveredAt: Date): void {
    if (this.cleanupScheduled) return;
    this.cleanupScheduled = true;
    const delay = Math.max(0, deliveredAt.getTime() + RECEIPT_RETENTION_MS - this.clock.now());
    this.clock.schedule(() => {
      this.cleanupScheduled = false;
      this.clock.run(this.pruneReceipts(this.clock.now()));
    }, delay);
  }

  private async pruneReceipts(now: number): Promise<void> {
    const oldest = await this.repository.pruneReceipts(new Date(now - RECEIPT_RETENTION_MS));
    if (oldest) this.armCleanup(oldest);
  }
}
