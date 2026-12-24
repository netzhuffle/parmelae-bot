import { Database } from 'bun:sqlite';
import { readdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { PrismaBunSQLite } from '@synapsenwerkstatt/prisma-bun-sqlite-adapter';
import { PrismaBunSQLiteAdapter } from '@synapsenwerkstatt/prisma-bun-sqlite-adapter/dist/adapter.js';
import { applyPendingMigrations } from '../src/Deploy/DatabaseMigrator.ts';
import { PrismaClient } from '../src/generated/prisma/client.ts';
import { ScheduledMessageRepository } from '../src/Repositories/ScheduledMessageRepository.ts';

export const age = (since: number) => (Bun.nanoseconds() - since) / 1e6;

export async function openDatabase(storage: string, path: string) {
  const migrationStart = Bun.nanoseconds();
  const migrationsDir = resolve('prisma/migrations');
  const stockFactory = new PrismaBunSQLite({url: storage === 'file' ? 'file:' + path : ':memory:'});
  let factory = stockFactory;
  let migrationCount;
  if (storage === 'file') {
    const { applied, skipped } = await applyPendingMigrations({databasePath: path, migrationsDir});
    migrationCount = {applied: applied.length, skipped: skipped.length};
  } else {
    // The file migrator owns and closes its SQLite handle. The memory prototype
    // must migrate the same handle that the Prisma client will actually use.
    const connection = new Database(':memory:', {safeIntegers: true});
    const names = (await readdir(migrationsDir, {withFileTypes: true}))
      .filter(entry => entry.isDirectory()).map(entry => entry.name).sort();
    for (const name of names) {
      connection.exec(await Bun.file(resolve(migrationsDir, name, 'migration.sql')).text());
    }
    const adapter = new PrismaBunSQLiteAdapter(connection);
    factory = {
      provider: stockFactory.provider,
      adapterName: stockFactory.adapterName,
      connect: async () => adapter,
      connectToShadowDb: stockFactory.connectToShadowDb.bind(stockFactory),
    } as PrismaBunSQLite;
    migrationCount = {applied: names.length, skipped: 0};
  }
  const migrationMs = age(migrationStart);
  const queryStart = Bun.nanoseconds();
  const prisma = new PrismaClient({adapter: factory, errorFormat: 'pretty'});
  const repository = new ScheduledMessageRepository(prisma);
  const rows = await repository.retrieveAll();
  const queryMs = age(queryStart);
  const schema = await prisma.$queryRaw<{ name: string, sql: string }[]>`
    SELECT name, sql FROM sqlite_master
    WHERE name NOT LIKE 'sqlite_%' AND name NOT LIKE '_prisma_migrations%'
    ORDER BY name
  `;
  const schemaHash = Bun.hash(JSON.stringify(schema)).toString(16);
  const fkCheck = await prisma.$queryRaw`PRAGMA foreign_key_check`;
  return {prisma, repository, rows, migrationCount, migrationMs, queryMs,
    schemaHash, schemaEntries: schema.length, fkCheck};
}
