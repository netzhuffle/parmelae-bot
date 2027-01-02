import { z } from 'zod';

import { image } from '../src/ImageSettings.ts';

export async function checkOpenAi(
  apiKey: string | undefined,
  request: (url: string, init: BunFetchRequestInit) => Promise<Response> = fetch,
): Promise<string | undefined> {
  if (!apiKey?.trim()) return 'Set OPENAI_API_KEY to check OpenAI access.';

  try {
    const response = await request(`https://api.openai.com/v1/models/${image.model}`, {
      headers: { Authorization: `Bearer ${apiKey}` },
      redirect: 'error',
      signal: AbortSignal.timeout(10_000),
      verbose: false,
    });
    if (!response.ok) return `OpenAI lookup for ${image.model} failed (HTTP ${response.status}).`;

    const metadata = z.object({ id: z.literal(image.model) });
    if (!metadata.safeParse(await response.json()).success)
      return `OpenAI did not return the expected model ${image.model}.`;
    return undefined;
  } catch {
    return 'Could not retrieve model metadata from OpenAI.';
  }
}

if (import.meta.main) {
  const failure = await checkOpenAi(Bun.env.OPENAI_API_KEY);
  if (failure) {
    console.error(failure);
    process.exitCode = 1;
  } else {
    console.log(`OpenAI accepted the key and returned metadata for ${image.model}.`);
  }
}
