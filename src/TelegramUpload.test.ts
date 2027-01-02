import { expect, test } from 'bun:test';

import { Telegraf } from 'telegraf';

test('Telegraf completes multipart photo uploads under Bun', async () => {
  const bytes = Buffer.alloc(256 * 1024, 0xab);
  let upload: Awaited<ReturnType<Request['formData']>> | undefined;
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    idleTimeout: 2,
    async fetch(request) {
      upload = await request.formData();
      return Response.json({ ok: true, result: { message_id: 1 } });
    },
  });
  try {
    const bot = new Telegraf('1:offline', { telegram: { apiRoot: server.url.href } });
    await bot.telegram.sendPhoto('-44', { source: bytes }, { caption: 'Fuchs' });
    expect(upload?.get('chat_id')).toBe('-44');
    expect(upload?.get('caption')).toBe('Fuchs');
    const photo = upload?.get('photo');
    if (!(photo instanceof File)) throw new Error('Missing photo upload');
    expect(Buffer.from(await photo.arrayBuffer())).toEqual(bytes);
  } finally {
    await server.stop(true);
  }
});
