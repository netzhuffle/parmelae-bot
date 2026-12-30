import { expect, it } from 'bun:test';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  cleanupDatabaseBackups,
  getBackupFiles,
  getBackupTimestamp,
} from '../../../src/Deploy/DatabaseBackup.js';

it('lists and retains the newest backup even if the older backup was copied last', async () => {
  const backupDir = mkdtempSync(join(tmpdir(), 'parmelae-'));
  const newest = 'sqlite-backup-2024-02-29-03-00-00.db';
  const oldest = 'sqlite-backup-2024-02-28-04-00-00.db';
  try {
    await Bun.write(join(backupDir, newest), 'newer');
    await Bun.write(join(backupDir, oldest), 'older');
    await Bun.write(join(backupDir, 'pre-restore-other.db'), 'other');

    const backups = await getBackupFiles(backupDir);
    expect(backups.map(({ name, created }) => [name, created.toISOString()])).toEqual([
      [newest, '2024-02-29T03:00:00.000Z'],
      [oldest, '2024-02-28T04:00:00.000Z'],
    ]);

    expect(await cleanupDatabaseBackups({ backupDir, maxBackups: 1 })).toBe(1);
    expect(readdirSync(backupDir).toSorted()).toEqual(['pre-restore-other.db', newest]);
  } finally {
    rmSync(backupDir, { recursive: true });
  }
});

it.each([
  'sqlite-backup-2023-02-29-00-00-00.db',
  'sqlite-backup-2024-01-01-24-00-00.db',
  'sqlite-backup-2024-01-01-00-00-00-copy.db',
])('uses creation time for %s', (name) => {
  const birthtime = new Date(1000);
  expect(getBackupTimestamp(name, { birthtime, mtime: new Date(2000) })).toEqual(birthtime);
});

it.each([new Date(0), new Date(-1), new Date(NaN)])(
  'uses modification time when creation time is unavailable (%s)',
  (birthtime) => {
    const mtime = new Date(2000);
    expect(getBackupTimestamp('sqlite-backup-old.db', { birthtime, mtime })).toEqual(mtime);
  },
);

it('rejects backups with no usable timestamp', () => {
  expect(() =>
    getBackupTimestamp('sqlite-backup-old.db', { birthtime: new Date(0), mtime: new Date(NaN) }),
  ).toThrow();
});
