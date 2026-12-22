import { describe, it, expect, setSystemTime } from 'bun:test';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createBackupFilename, ensureBackupDirectory } from '../backup-database.ts';

describe('Backup Database Script', () => {
  describe('createBackupFilename', () => {
    it('should create filename with correct format', () => {
      const filename = createBackupFilename();

      expect(filename).toMatch(/^sqlite-backup-\d{4}-\d{2}-\d{2}-\d{2}-\d{2}-\d{2}\.db$/);
    });

    it('should create unique filenames for different times', () => {
      const baseTime = new Date('2024-01-15T10:30:45Z');
      setSystemTime(baseTime);

      const filename1 = createBackupFilename();

      setSystemTime(new Date(baseTime.getTime() + 1000));

      const filename2 = createBackupFilename();

      setSystemTime();

      expect(filename1).toBe('sqlite-backup-2024-01-15-10-30-45.db');
      expect(filename2).toBe('sqlite-backup-2024-01-15-10-30-46.db');
      expect(filename1).not.toBe(filename2);
    });
  });

  describe('ensureBackupDirectory', () => {
    it('creates a missing directory and accepts it on repeated calls', async () => {
      const root = mkdtempSync(join(tmpdir(), 'parmelae-'));
      try {
        const directory = join(root, 'backups');
        await ensureBackupDirectory(directory);
        expect(existsSync(directory)).toBe(true);
        await ensureBackupDirectory(directory);
        expect(existsSync(directory)).toBe(true);
      } finally {
        rmSync(root, { recursive: true });
      }
    });
  });

  describe('Backup script structure', () => {
    it('should export required functions', () => {
      expect(typeof createBackupFilename).toBe('function');
      expect(typeof ensureBackupDirectory).toBe('function');
    });

    it('should create valid timestamp format', () => {
      const filename = createBackupFilename();
      const parts = filename.split('-');

      expect(parts[0]).toBe('sqlite');
      expect(parts[1]).toBe('backup');
      expect(parts[2]).toMatch(/^\d{4}$/);
      expect(parts[3]).toMatch(/^\d{2}$/);
      expect(parts[4]).toMatch(/^\d{2}$/);
      expect(parts[5]).toMatch(/^\d{2}$/);
      expect(parts[6]).toMatch(/^\d{2}$/);
      expect(parts[7]).toMatch(/^\d{2}\.db$/);
    });
  });
});
