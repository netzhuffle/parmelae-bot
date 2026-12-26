import { expect } from 'bun:test';

import { journey } from './journey.js';
import { withSession } from './session.js';

const bob = { userId: 3, firstName: 'Bob' };

journey('interleaved chats keep independent repetition streaks', async (launch) => {
  const session = await launch();
  await withSession(session, async () => {
    await session.send({ text: 'Echo' });
    await session.send({ chatId: -43, sticker: 'plum' });
    await session.send({ ...bob, text: 'Echo' });
    await session.send({ ...bob, chatId: -43, sticker: 'plum' });

    const { events, turns } = await session.inspect();
    expect(turns).toEqual([]);
    expect(events.map(({ method, payload }) => ({ method, payload }))).toEqual([
      { method: 'sendMessage', payload: { chat_id: '-42', text: 'Echo' } },
      { method: 'sendSticker', payload: { chat_id: '-43', sticker: 'plum' } },
    ]);
  });
});

journey('a sticker and text matching its file ID do not repeat each other', async (launch) => {
  const session = await launch();
  await withSession(session, async () => {
    await session.send({ sticker: 'apple' });
    await session.send({ ...bob, text: 'apple' });
    await session.send({ sticker: 'apple' });

    const { events, turns } = await session.inspect();
    expect(turns).toEqual([]);
    expect(events).toEqual([]);
  });
});
