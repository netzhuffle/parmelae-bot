import { expect } from 'bun:test';
import { join } from 'node:path';

import { journey } from './journey.js';
import { replay } from './replay.js';

journey('replay preserves manual release order, simulated time and restart', async (launch) => {
  const session = await launch();
  try {
    await session.manual();
    await session.random(0.8);
    await session.send({ text: '@TestBot first' });
    await session.send({ text: '@TestBot second', userId: 3, firstName: 'Bob' });
    await session.answer(2, { chunks: ['For Bob'] });
    await session.advance(500);
    await session.answer(1, { chunks: ['For Alice'] });
    await session.restart();
    const original = await session.inspect();
    await session.close();
    const copy = await replay(session.evidenceDir, launch);
    expect(copy.evidenceDir).not.toBe(session.evidenceDir);
    expect(copy.state).toEqual(original);
    expect(copy.state.messages.slice(-2)).toMatchObject([
      { text: 'For Bob', reply_to_message: { message_id: 2 } },
      { text: 'For Alice', reply_to_message: { message_id: 1 } },
    ]);
    expect(await Bun.file(join(copy.evidenceDir, 'timeline.txt')).text()).toContain('restart');
    expect(await Bun.file(join(copy.evidenceDir, 'state.json')).json()).toEqual(original);
  } finally {
    await session.close();
  }
});

journey('replay restores the secondary bot that sent the original message', async (launch) => {
  const session = await launch({ secondaryBot: true });
  try {
    await session.send({ text: 'Platform seven' }, 'OtherBot');
  } finally {
    await session.close();
  }
  const copy = await replay(session.evidenceDir, launch);
  expect(copy.state.messages).toMatchObject([
    { text: 'Platform seven', from: { username: 'OtherBot', is_bot: true } },
  ]);
});
