import type { ImageGenerateParamsNonStreaming } from 'openai/resources/images';

export const image = {
  model: 'gpt-image-2.6-flare',
  size: '1024x1024',
  quality: 'high',
  output_format: 'png',
  n: 1,
} as const satisfies Omit<ImageGenerateParamsNonStreaming, 'prompt'>;
