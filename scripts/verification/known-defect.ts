import { test } from 'bun:test';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { launch, withSession, type Session } from './session.js';

export function knownDefect(
  name: string,
  run: (session: Session) => Promise<'reproduced' | 'fixed'>,
  options?: Parameters<typeof launch>[0],
) {
  test(
    name,
    async () => {
      const session = await launch(options);
      const path = join(session.evidenceDir, 'assertions.json');
      try {
        const result = await withSession(session, () => run(session));
        if (result !== 'reproduced') throw new Error('Unexpected pass: ' + name);
        writeFileSync(path, JSON.stringify({ name, result }));
        console.warn('KNOWN FAILURE: ' + name + ' (evidence in ' + session.evidenceDir + ')');
      } catch (error) {
        writeFileSync(path, JSON.stringify({ name, result: 'changed', error: String(error) }));
        console.error('Verification evidence in ' + session.evidenceDir);
        throw error;
      }
    },
    30000,
  );
}
