import { Database } from 'bun:sqlite';
import { join } from 'node:path';

import { readInstallation } from './evidence.js';
import type { Session } from './session.js';

export async function storedUsage(session: Session) {
  const { scratch } = await readInstallation(session.evidenceDir);
  using db = new Database(join(scratch, 'chat.db'), { readonly: true, safeIntegers: true });
  return db
    .query(`
    SELECT m.fromId, u.* FROM MessageUsage u JOIN Message m ON m.id = u.messageId
    ORDER BY u.messageId, u.kind
  `)
    .all();
}
