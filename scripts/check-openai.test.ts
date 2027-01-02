import { expect, mock, test } from 'bun:test';

import { checkOpenAi } from './check-openai.ts';

test('a missing key fails before any request', async () => {
  const request = mock(async () => new Response());
  expect(await checkOpenAi(undefined, request)).toContain('OPENAI_API_KEY');
  expect(await checkOpenAi('   ', request)).toContain('OPENAI_API_KEY');
  expect(request).not.toHaveBeenCalled();
});

test('the check only reads the configured image model with the supplied key', async () => {
  const model = 'gpt-image-2.6-flare';
  const requests: Request[] = [];
  const failure = await checkOpenAi('test-key', async (url, init) => {
    requests.push(new Request(url, init));
    return Response.json({ id: model });
  });
  expect(failure).toBeUndefined();
  expect(requests).toHaveLength(1);
  expect(requests[0]?.method).toBe('GET');
  expect(requests[0]?.url).toBe(`https://api.openai.com/v1/models/${model}`);
  expect(requests[0]?.headers.get('authorization')).toBe('Bearer test-key');
  expect(requests[0]?.redirect).toBe('error');
});

test.each([401, 403, 404, 429, 500])('HTTP %i reports only a safe status', async (status) => {
  const failure = await checkOpenAi(
    'test-key',
    async () => new Response('secret test-key', { status }),
  );
  expect(failure).toContain(`HTTP ${status}`);
  expect(failure).not.toContain('secret');
  expect(failure).not.toContain('test-key');
});

test('unexpected metadata, invalid JSON and transport errors fail without exposing details', async () => {
  for (const request of [
    async () => Response.json({ id: 'secret' }),
    async () => new Response('secret'),
    async () => {
      throw new Error('secret');
    },
  ]) {
    const failure = await checkOpenAi('secret', request);
    expect(failure).toBeTruthy();
    expect(failure).not.toContain('secret');
  }
});
