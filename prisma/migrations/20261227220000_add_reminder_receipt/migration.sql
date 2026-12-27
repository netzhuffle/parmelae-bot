CREATE TABLE "ReminderReceipt" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "chatId" BIGINT NOT NULL,
    "telegramMessageId" INTEGER NOT NULL,
    "seconds" BIGINT NOT NULL,
    "text" TEXT NOT NULL,
    "sendAt" DATETIME NOT NULL,
    "deliveredAt" DATETIME,
    "announcementClaimed" BOOLEAN NOT NULL DEFAULT false,
    "scheduledMessageId" INTEGER,
    CONSTRAINT "ReminderReceipt_scheduledMessageId_fkey" FOREIGN KEY ("scheduledMessageId") REFERENCES "ScheduledMessage" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "ReminderReceipt_scheduledMessageId_key" ON "ReminderReceipt"("scheduledMessageId");

CREATE UNIQUE INDEX "ReminderReceipt_chatId_telegramMessageId_seconds_text_key" ON "ReminderReceipt"("chatId", "telegramMessageId", "seconds", "text");

CREATE INDEX "ReminderReceipt_deliveredAt_idx" ON "ReminderReceipt"("deliveredAt");
