import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';

import { z } from 'zod';

import { actionSchema, receiptSchema } from './protocol.js';
import { launch, type Session } from './session.js';

const command = z.object({
  id: z.string().min(1),
  action: z.union([actionSchema, z.strictObject({ type: z.literal('reset') })]),
});
const response = z.union([
  z.object({ id: z.string(), evidenceDir: z.string(), receipt: receiptSchema }),
  z.object({ error: z.string() }),
]);

function publish(path: string, data: unknown) {
  writeFileSync(path + '.tmp', JSON.stringify(data), { flag: 'wx', mode: 0o600 });
  renameSync(path + '.tmp', path);
}

function take(path: string): unknown {
  const contents = readFileSync(path, 'utf8');
  rmSync(path);
  return JSON.parse(contents);
}

const requestName = /^[a-f0-9-]{36}\.request$/;

/* oxlint-disable no-await-in-loop -- The controller must finish each action before reading the next request. */
async function serve(mailbox: string) {
  mkdirSync(mailbox, { mode: 0o700 });
  let stopping = false;
  const stop = () => {
    stopping = true;
  };
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
  let session: Session | undefined;
  try {
    session = await launch();
    await session.manual();
    publish(join(mailbox, 'session.json'), session.id);
    console.log(
      JSON.stringify({
        id: session.id,
        evidenceDir: session.evidenceDir,
        receipt: await session.ready(),
      }),
    );
    while (!stopping) {
      const next = readdirSync(mailbox).find((name) => requestName.test(name));
      if (!next) {
        await Bun.sleep(20);
        continue;
      }
      const request = join(mailbox, next);
      const reply = request + '.reply';
      let action: z.infer<typeof command>['action'];
      try {
        const input = command.parse(take(request));
        if (input.id !== session.id) throw new Error('Session ID mismatch');
        action = input.action;
      } catch (error) {
        publish(reply, { error: String(error) });
        continue;
      }
      try {
        if (action.type === 'reset') {
          session = await session.reset();
          await session.manual();
          publish(join(mailbox, 'session.json'), session.id);
        }
        const receipt =
          action.type === 'reset' ? await session.ready() : await session.dispatch(action);
        publish(reply, { id: session.id, evidenceDir: session.evidenceDir, receipt });
        if (receipt.type === 'closed') stopping = true;
      } catch (error) {
        publish(reply, { error: String(error) });
        process.exitCode = 1;
        stopping = true;
      }
      // Let the last client collect its receipt, even when the worker failed.
      if (stopping) {
        const deadline = performance.now() + 2000;
        while (existsSync(reply) && performance.now() < deadline) await Bun.sleep(10);
      }
    }
  } finally {
    try {
      await session?.close();
    } finally {
      for (const name of readdirSync(mailbox)) {
        if (name === 'session.json' || requestName.test(name.replace(/(\.reply)?(\.tmp)?$/, ''))) {
          rmSync(join(mailbox, name), { force: true });
        }
      }
      if (readdirSync(mailbox).length === 0) rmdirSync(mailbox);
    }
  }
}

/* oxlint-enable no-await-in-loop */

const usage = `bun scripts/verification/cli.ts launch MAILBOX
bun scripts/verification/cli.ts doctor|inspect|restart|reset|close MAILBOX ID
bun scripts/verification/cli.ts act MAILBOX ID '{"type":"send","input":{"text":"/info@TestBot"}}'`;

async function main([verb, path, id, json, ...extra]: string[]) {
  if (!path || extra.length) throw new Error(usage);
  const mailbox = resolve(path);
  if (verb === 'launch' && id === undefined) return serve(mailbox);
  if (!id || (verb === 'act') !== (json !== undefined)) throw new Error(usage);
  const action = verb === 'act' ? JSON.parse(json) : { type: verb === 'doctor' ? 'ready' : verb };
  const request = join(mailbox, crypto.randomUUID() + '.request');
  if (!existsSync(join(mailbox, 'session.json')))
    throw new Error('No active verification session in ' + mailbox);
  publish(request, command.parse({ id, action }));
  const reply = request + '.reply';
  const deadline = performance.now() + 40000;
  while (!existsSync(reply)) {
    if (!existsSync(mailbox)) throw new Error('Session stopped without a receipt');
    if (performance.now() > deadline) {
      rmSync(request, { force: true });
      throw new Error('No receipt. Check the session before retrying.');
    }
    // oxlint-disable-next-line no-await-in-loop -- Wait for the controller to publish this receipt.
    await Bun.sleep(10);
  }
  const result = response.parse(take(reply));
  if ('error' in result) throw new Error(result.error);
  console.log(JSON.stringify(result));
  if (result.receipt.type === 'failed') process.exitCode = 1;
}

try {
  await main(process.argv.slice(2));
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
