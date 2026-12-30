import assert from 'node:assert/strict';
import { join } from 'node:path';

import { defaults } from './defaults.js';
import { readInstallation } from './evidence.js';
import { actionSchema } from './protocol.js';
import { launch, withSession } from './session.js';

export async function replay(directory: string, start = launch) {
  const installation = await readInstallation(directory);
  assert.deepEqual(installation.defaults, defaults, 'Incompatible verification defaults');
  const lines = await Bun.file(join(directory, 'actions.jsonl')).text();
  const actions = lines
    .trimEnd()
    .split('\n')
    .map((line) => actionSchema.parse(JSON.parse(line)));
  const session = await start({
    secondaryBot: installation.secondaryBot,
    username: installation.username,
  });
  return withSession(session, async () => {
    for (const action of actions) {
      if (action.type === 'close') break;
      if (action.type === 'ready' || action.type === 'inspect') continue;
      // oxlint-disable-next-line no-await-in-loop -- Replay the logged release order.
      await session.dispatch(action);
    }
    return { evidenceDir: session.evidenceDir, state: await session.inspect() };
  });
}
if (import.meta.main) {
  const directory = process.argv[2];
  if (!directory) throw new Error('Expected a session evidence directory');
  console.log(JSON.stringify(await replay(directory)));
}
