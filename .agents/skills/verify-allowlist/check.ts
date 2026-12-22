#!/usr/bin/env bun
import assert from 'node:assert/strict';

import { AllowlistedReplyStrategy } from '../../../src/AllowlistedReplyStrategy';
import type { Config } from '../../../src/Config.js';
import type { TelegramMessageWithRelations } from '../../../src/Repositories/Types.js';
class Probe extends AllowlistedReplyStrategy {
  calls = 0;
  answer = false;
  willHandleAllowlisted() {
    this.calls++;
    return this.answer;
  }
  async handle() {
    throw Error('Unexpected handling');
  }
}
const ids = [-1000000000001n, -1n, 0n, 1n, 9007199254740993n];
let count = 0;
function check(chatAllowlist: bigint[]) {
  const probe = new Probe({ chatAllowlist } as unknown as Config);
  for (const chatId of ids) {
    for (const answer of [false, true]) {
      probe.calls = 0;
      probe.answer = answer;
      const member = chatAllowlist.some((id) => id === chatId);
      const result = probe.willHandle({ chatId } as TelegramMessageWithRelations);
      assert.deepEqual(
        { result, calls: probe.calls },
        { result: member && answer, calls: Number(member) },
        `list=[${chatAllowlist}] chat=${chatId} answer=${answer} result=${result} calls=${probe.calls}`,
      );
      count++;
    }
  }
  if (chatAllowlist.length < 4) for (const id of ids) check([...chatAllowlist, id]);
}
check([]);
assert.equal(count, 7810);
console.log('Passed', count, 'allowlist cases');
