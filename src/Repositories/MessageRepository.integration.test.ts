import { test, expect } from 'bun:test';
import { rejects } from 'node:assert/strict';

import { PrismaBunSQLite } from '@synapsenwerkstatt/prisma-bun-sqlite-adapter';

import { PrismaClient } from '../generated/prisma/client.js';
import { MessageRepository } from './MessageRepository.js';

test('a failed tool response rolls back its announcement and sibling responses', async () => {
  const prisma = new PrismaClient({ adapter: new PrismaBunSQLite({ url: ':memory:' }) });
  try {
    await prisma.$executeRaw`CREATE TABLE Message (id INTEGER PRIMARY KEY, toolCalls JSON)`;
    await prisma.$executeRaw`CREATE TABLE ToolMessage (id INTEGER PRIMARY KEY, messageId INTEGER, toolCallId TEXT, text TEXT CHECK(text <> 'invalid'))`;
    await prisma.$executeRaw`INSERT INTO Message (id) VALUES (1)`;
    const repository = new MessageRepository(prisma);
    const calls = ['first', 'second'].map((id) => ({ id, name: 'search', args: {} }));
    const persist = (text: string) =>
      repository.updateToolCalls(1, calls, [
        { toolCallId: 'first', text: 'ok' },
        { toolCallId: 'second', text },
      ]);
    const read = () =>
      prisma.message.findUniqueOrThrow({
        where: { id: 1 },
        select: {
          toolCalls: true,
          toolMessages: { select: { text: true }, orderBy: { id: 'asc' } },
        },
      });
    await rejects(persist('invalid'));
    expect(await read()).toEqual({ toolCalls: null, toolMessages: [] });
    await persist('done');
    expect(await read()).toEqual({
      toolCalls: calls,
      toolMessages: [{ text: 'ok' }, { text: 'done' }],
    });
  } finally {
    await prisma.$disconnect();
  }
});
