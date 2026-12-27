import type { PrismaClient } from '../generated/prisma/client.js';
import type { ReminderReceiptModel } from '../generated/prisma/models/ReminderReceipt.js';

type ReminderIdentity = Pick<
  ReminderReceiptModel,
  'chatId' | 'telegramMessageId' | 'seconds' | 'text'
>;

export class ReminderRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async checkStartup(): Promise<void> {
    await Promise.all([
      this.prisma.scheduledMessage.findFirst({ select: { id: true } }),
      this.prisma.reminderReceipt.findFirst({ select: { id: true } }),
    ]);
  }

  async recoverPending(now: Date) {
    const [, pending] = await this.prisma.$transaction([
      this.prisma.reminderReceipt.updateMany({
        where: { scheduledMessageId: null, deliveredAt: null },
        data: { deliveredAt: now },
      }),
      this.prisma.scheduledMessage.findMany({
        select: { id: true, sendAt: true },
        orderBy: [{ sendAt: 'asc' }, { id: 'asc' }],
      }),
    ]);
    return pending;
  }

  pendingMessage(id: number) {
    return this.prisma.$transaction((tx) =>
      tx.scheduledMessage.findUnique({
        where: { id },
        select: { text: true, chatId: true },
      }),
    );
  }

  reserve(identity: ReminderIdentity, fromId: bigint, sendAt: Date, expiredBy: Date) {
    return this.prisma.$transaction(async (prisma) => {
      await prisma.reminderReceipt.deleteMany({
        where: { ...identity, deliveredAt: { lte: expiredBy } },
      });
      const existing = await prisma.reminderReceipt.findUnique({
        where: { request: identity },
        select: { id: true, sendAt: true },
      });
      if (existing) return { ...existing, created: false, scheduledMessage: null };

      const { chatId, text } = identity;
      const receipt = await prisma.reminderReceipt.create({
        data: {
          ...identity,
          sendAt,
          scheduledMessage: { create: { chatId, fromId, text, sendAt } },
        },
        select: {
          id: true,
          sendAt: true,
          scheduledMessage: { select: { id: true, sendAt: true } },
        },
      });
      return { ...receipt, created: true };
    });
  }

  async claimAnnouncement(id: number, expiredBy: Date): Promise<boolean> {
    const { count } = await this.prisma.$transaction((tx) =>
      tx.reminderReceipt.updateMany({
        where: {
          id,
          announcementClaimed: false,
          OR: [{ deliveredAt: null }, { deliveredAt: { gt: expiredBy } }],
        },
        data: { announcementClaimed: true },
      }),
    );
    return count === 1;
  }

  async releaseAnnouncement(id: number): Promise<void> {
    await this.prisma.$transaction((tx) =>
      tx.reminderReceipt.updateMany({
        where: { id, announcementClaimed: true },
        data: { announcementClaimed: false },
      }),
    );
  }

  async completeDelivery(id: number, deliveredAt: Date): Promise<boolean> {
    const [{ count }] = await this.prisma.$transaction([
      this.prisma.reminderReceipt.updateMany({
        where: { scheduledMessageId: id },
        data: { deliveredAt },
      }),
      this.prisma.scheduledMessage.deleteMany({ where: { id } }),
    ]);
    return count === 1;
  }

  async pruneReceipts(expiredBy: Date): Promise<Date | null> {
    const [, oldest] = await this.prisma.$transaction([
      this.prisma.reminderReceipt.deleteMany({ where: { deliveredAt: { lte: expiredBy } } }),
      this.prisma.reminderReceipt.findFirst({
        where: { deliveredAt: { not: null } },
        orderBy: { deliveredAt: 'asc' },
        select: { deliveredAt: true },
      }),
    ]);
    return oldest?.deliveredAt ?? null;
  }
}
