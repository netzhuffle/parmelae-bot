import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';

import { defaults } from './defaults.js';
import { Evidence } from './evidence.js';
import type { ExternalPlan } from './external.js';
import { workerCommand } from './isolation.js';
import { type MinecraftStep, serverName } from './minecraft.js';
import type { ResponseScript, Step } from './model.js';
import { type Action, type Progress, type Receipt, receiptSchema } from './protocol.js';
import type { Input, Rejection } from './telegram.js';

async function* responses(
  stdout: ReadableStream<Uint8Array>,
  evidence: Evidence,
): AsyncGenerator<Receipt, never> {
  let pending = '';
  const decoder = new TextDecoder();
  for await (const chunk of stdout) {
    const lines = (pending + decoder.decode(chunk, { stream: true })).split('\n');
    pending = lines.pop()!;
    for (const line of lines) {
      const receipt = receiptSchema.parse(JSON.parse(line));
      if (
        receipt.type === 'telegram' ||
        receipt.type === 'model' ||
        receipt.type === 'external' ||
        receipt.type === 'command'
      )
        evidence.record(receipt);
      else yield receipt;
    }
  }
  throw new Error('Worker exited without a response');
}

export type Session = Awaited<ReturnType<typeof launch>>;

export async function launch({
  evidenceRoot = Bun.env.PARMELAE_EVIDENCE_DIR ?? tmpdir(),
  secondaryBot = false,
  username = defaults.username,
} = {}) {
  mkdirSync(evidenceRoot, { recursive: true });
  const evidenceDir = mkdtempSync(resolve(evidenceRoot, 'verification-'));
  const id = basename(evidenceDir);
  const scratch = mkdtempSync(resolve(tmpdir(), 'parmelae-'));
  const start = () =>
    Bun.spawn(workerCommand(join(import.meta.dir, 'worker.ts')), {
      cwd: resolve(import.meta.dir, '../..'),
      env: {
        VERIFICATION_ID: id,
        TMPDIR: scratch,
        MINECRAFT_SERVER_NAME: serverName,
        ...(secondaryBot ? { USERNAME_2: 'OtherBot', TELEGRAM_TOKEN_2: '1000001:offline' } : {}),
        TZ: defaults.timezone,
        USERNAME: username,
        TELEGRAM_TOKEN: '1:offline',
        CHAT_ALLOWLIST: defaults.allowlist,
        OPENAI_API_KEY: 'offline',
        HELICONE_API_KEY: 'offline',
        SERPAPI_API_KEY: 'offline',
        DATABASE_URL: 'file:' + scratch + '/chat.db',
      },
      stdin: 'pipe',
      stdout: 'pipe',
      stderr: Bun.file(join(evidenceDir, 'worker.log')),
    });

  let child: ReturnType<typeof start> | undefined;
  try {
    child = start();
    writeFileSync(
      join(evidenceDir, 'installation.json'),
      JSON.stringify({ id, scratch, secondaryBot, username, pid: child.pid, defaults }),
    );
  } catch (error) {
    child?.kill('SIGKILL');
    await child?.exited;
    rmSync(scratch, { recursive: true, force: true });
    throw error;
  }

  const worker = child;
  const evidence = new Evidence(evidenceDir);
  const stream = responses(worker.stdout, evidence);
  let phase: 'idle' | 'busy' | 'closed' = 'idle';

  let progress: Progress = { type: 'settled' };
  async function dispatch(action: Action): Promise<Exclude<Receipt, { type: 'failed' }>> {
    if (action.type === 'close' && phase === 'idle') await dispatch({ type: 'inspect' });
    const expected =
      action.type === 'inspect'
        ? 'snapshot'
        : action.type === 'close'
          ? 'closed'
          : action.type === 'ready'
            ? 'ready'
            : 'settled';
    assert(phase === 'idle', 'Session is ' + phase);
    phase = 'busy';
    let timedOut = false;
    let failure: Extract<Receipt, { type: 'failed' }> | undefined;
    const watchdog = setTimeout(() => {
      timedOut = true;
      worker.kill('SIGKILL');
    }, 15000);
    try {
      const line = JSON.stringify(action) + '\n';
      evidence.action(action);
      await worker.stdin.write(line);
      await worker.stdin.flush();
      const { value } = await stream.next();
      if (value.type === 'failed') {
        failure = value;
        throw new Error(value.detail);
      }
      assert(
        value.type === expected || (expected === 'settled' && value.type === 'waiting'),
        'Unexpected receipt ' + value.type,
      );
      if (value.type === 'settled' || value.type === 'waiting') progress = value;
      if (value.type === 'ready') assert.equal(value.id, id);
      if (value.type === 'closed') {
        await worker.stdin.end();
        assert.equal(await worker.exited, 0);
        phase = 'closed';
      } else {
        phase = 'idle';
      }
      evidence.record(value);
      return value;
    } catch (error) {
      phase = 'closed';
      worker.kill('SIGKILL');
      const code = await worker.exited;
      // oxlint-disable-next-line typescript/no-unnecessary-condition -- The watchdog can set timedOut while dispatch awaits the worker.
      const detail = timedOut
        ? 'Worker timed out during ' +
          JSON.stringify(action) +
          '. Last progress: ' +
          JSON.stringify(progress)
        : error instanceof Error
          ? error.message
          : String(error);
      evidence.record({
        type: 'failed',
        detail,
        code,
        signal: worker.signalCode,
        state: failure?.state,
      });
      throw new Error(detail + ' (evidence in ' + evidenceDir + ')', { cause: error });
    } finally {
      clearTimeout(watchdog);
      if (phase === 'closed') rmSync(scratch, { recursive: true, force: true });
    }
  }

  const ready = async () => {
    const receipt = await dispatch({ type: 'ready' });
    assert(receipt.type === 'ready');
    return receipt;
  };
  const step = async (action: Action): Promise<Progress> => {
    const receipt = await dispatch(action);
    assert(receipt.type === 'settled' || receipt.type === 'waiting');
    return receipt;
  };
  await ready();
  return {
    id,
    evidenceDir,
    ready,
    dispatch,
    manual: () => step({ type: 'manual' }),
    answer: (turn: number, response: ResponseScript) =>
      step({ type: 'answer', id: turn, response }),
    async external(steps: ExternalPlan) {
      await dispatch({ type: 'external', steps });
    },
    async minecraft(response: MinecraftStep) {
      await dispatch({ type: 'minecraft', step: response });
    },
    async reject(rejection: Rejection) {
      await dispatch({ type: 'reject', rejection });
    },
    async plan(steps: Step[]) {
      await dispatch({ type: 'plan', steps });
    },
    async random(value: number) {
      await dispatch({ type: 'random', value });
    },
    advance: (milliseconds: number) => step({ type: 'advance', milliseconds }),
    async restart() {
      await dispatch({ type: 'restart' });
    },
    async reset() {
      await dispatch({ type: 'close' });
      return launch({ evidenceRoot, secondaryBot, username });
    },
    async seed(input: Input, author?: string) {
      await dispatch({ type: 'seed', input, username: author });
    },
    send: (input: Input, author?: string) => step({ type: 'send', input, username: author }),
    async inspect() {
      const receipt = await dispatch({ type: 'inspect' });
      assert(receipt.type === 'snapshot');
      return receipt.state;
    },
    async close() {
      if (phase !== 'closed') await dispatch({ type: 'close' });
    },
  };
}

export async function withSession<T>(session: Session, run: () => Promise<T>): Promise<T> {
  let result: T;
  try {
    result = await run();
  } catch (error) {
    await session.close().catch((cleanup) => console.error('Additional cleanup failure', cleanup));
    throw error;
  }
  await session.close();
  return result;
}
