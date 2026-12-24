import { test } from 'bun:test';
import { mkdtempSync, readdirSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { launch as start } from './session.js';

export function journey(
  name: string,
  run: (launch: typeof start) => Promise<void>,
  timeout = 30000,
) {
  test(
    name,
    async () => {
      const destination = Bun.env.PARMELAE_EVIDENCE_DIR;
      const root = destination ?? tmpdir();
      mkdirSync(root, { recursive: true });
      const evidenceRoot = mkdtempSync(join(root, 'journey-'));
      let passed = false;
      let error: string | undefined;
      try {
        await run((options) => start({ ...options, evidenceRoot }));
        passed = true;
      } catch (cause) {
        error = cause instanceof Error ? (cause.stack ?? cause.message) : String(cause);
        console.error('Verification evidence in ' + evidenceRoot);
        throw cause;
      } finally {
        if (passed && !destination) rmSync(evidenceRoot, { recursive: true, force: true });
        else
          for (const dir of readdirSync(evidenceRoot)) {
            writeFileSync(
              join(evidenceRoot, dir, 'assertions.json'),
              JSON.stringify({ name, passed, error }, null, 2),
            );
          }
      }
    },
    timeout,
  );
}
