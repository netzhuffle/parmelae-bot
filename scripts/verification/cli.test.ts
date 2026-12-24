import { expect, test } from 'bun:test';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const cli = [process.execPath, '--no-env-file', join(import.meta.dir, 'cli.ts')];

function invoke(...args: string[]) {
  const { exitCode, stdout, stderr } = Bun.spawnSync([...cli, ...args], { timeout: 20000 });
  if (exitCode !== 0) throw new Error(stderr.toString());
  return JSON.parse(stdout.toString());
}

async function checkCleanup(evidenceDir: string, result: string) {
  const { scratch } = await Bun.file(join(evidenceDir, 'installation.json')).json();
  expect(existsSync(scratch)).toBe(false);
  expect(await Bun.file(join(evidenceDir, 'events.jsonl')).text()).toContain(result);
}

async function explore(run: (mailbox: string, id: string) => Promise<void>, expectedExit: number) {
  const mailbox = join(tmpdir(), 'verification-cli-' + crypto.randomUUID());
  const controller = Bun.spawn([...cli, 'launch', mailbox], { stdout: 'pipe', stderr: 'inherit' });
  try {
    const output = controller.stdout.getReader();
    let line = '';
    while (!line.includes('\n')) {
      const { done, value } = await output.read();
      if (done) throw new Error('Controller exited before readiness');
      line += new TextDecoder().decode(value);
    }
    const { id, receipt } = JSON.parse(line);
    expect(receipt).toMatchObject({ type: 'ready', id });
    await run(mailbox, id);
    expect(await controller.exited).toBe(expectedExit);
    expect(existsSync(mailbox)).toBe(false);
  } finally {
    if (controller.exitCode === null) controller.kill();
    await controller.exited;
  }
}

test('separate commands share one installation until reset invalidates its address', async () => {
  await explore(async (mailbox, id) => {
    const { evidenceDir, receipt } = invoke('doctor', mailbox, id);
    expect(receipt).toMatchObject({ type: 'ready', id });
    const send = JSON.stringify({ type: 'send', input: { text: '/info@TestBot' } });
    expect(invoke('act', mailbox, id, send).receipt.type).toBe('settled');
    const { messages, history } = invoke('inspect', mailbox, id).receipt.state;
    expect(messages).toHaveLength(2);
    expect(messages[1].reply_to_message.message_id).toBe(messages[0].message_id);
    expect(history[0].text).toBe('/info@TestBot');

    const fresh = invoke('reset', mailbox, id);
    expect(fresh.id).not.toBe(id);
    await checkCleanup(evidenceDir, '"type":"closed"');
    expect(() => invoke('act', mailbox, id, send)).toThrow('Session ID mismatch');
    expect(invoke('inspect', mailbox, fresh.id).receipt.state).toMatchObject({
      messages: [],
      history: [],
    });
    expect(invoke('close', mailbox, fresh.id).receipt.type).toBe('closed');
    await checkCleanup(fresh.evidenceDir, '"type":"closed"');
  }, 0);
}, 30000);

test('a failed action closes the installation and retains evidence', async () => {
  await explore(async (mailbox, id) => {
    const { evidenceDir } = invoke('doctor', mailbox, id);
    const bad = JSON.stringify({ type: 'send', input: { text: 'hello', replyTo: 999 } });
    expect(() => invoke('act', mailbox, id, bad)).toThrow('message to be replied not found');
    await checkCleanup(evidenceDir, '"type":"failed"');
  }, 1);
}, 30000);

test('an agent inspects the request and replies with a tool, chunks or an error across commands', async () => {
  await explore(async (mailbox, id) => {
    function act(action: unknown) {
      return invoke('act', mailbox, id, JSON.stringify(action)).receipt;
    }
    const waiting = { type: 'waiting', model: [1], clock: [] };
    expect(act({ type: 'send', input: { text: '@TestBot time?' } })).toEqual(waiting);
    const { turns } = invoke('inspect', mailbox, id).receipt.state;
    expect(turns[0].request.input.at(-1)).toMatchObject({
      role: 'user',
      content: '@TestBot time?',
    });
    expect(
      act({ type: 'answer', id: 1, response: { tool: { name: 'date-time', arguments: {} } } }),
    ).toEqual({ ...waiting, model: [2] });
    expect(act({ type: 'answer', id: 2, response: { chunks: ['It is ', 'nine'] } })).toEqual({
      type: 'settled',
    });
    const before = invoke('inspect', mailbox, id).receipt.state;
    expect(before.messages.at(-1)).toMatchObject({
      text: 'It is nine',
      reply_to_message: { message_id: 1 },
    });
    expect(invoke('restart', mailbox, id).receipt.type).toBe('settled');
    expect(invoke('inspect', mailbox, id).receipt.state).toEqual(before);
    expect(act({ type: 'send', input: { text: '@TestBot again' } })).toEqual({
      ...waiting,
      model: [3],
    });
    const { now } = invoke('doctor', mailbox, id).receipt;
    expect(act({ type: 'answer', id: 3, response: { error: 'Temporarily unavailable' } })).toEqual({
      type: 'waiting',
      model: [],
      clock: [now + 30],
    });
    expect(act({ type: 'advance', milliseconds: 30 })).toEqual({ ...waiting, model: [4] });
    expect(act({ type: 'answer', id: 4, response: { chunks: ['Recovered'] } })).toEqual({
      type: 'settled',
    });
    expect(invoke('inspect', mailbox, id).receipt.state.messages.at(-1).text).toBe('Recovered');
    invoke('close', mailbox, id);
  }, 0);
}, 30000);

test('closing an exploration with a held request cleans up the installation', async () => {
  await explore(async (mailbox, id) => {
    const { receipt, evidenceDir } = invoke(
      'act',
      mailbox,
      id,
      JSON.stringify({ type: 'send', input: { text: '@TestBot wait' } }),
    );
    expect(receipt.type).toBe('waiting');
    invoke('close', mailbox, id);
    await checkCleanup(evidenceDir, '"type":"closed"');
  }, 0);
}, 30000);
