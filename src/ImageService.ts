import { APIError } from 'openai';
import type { ImagesResponse } from 'openai/resources/images';
import { z } from 'zod';

export class ImageService {
  constructor(
    private readonly generate: (prompt: string) => Promise<Pick<ImagesResponse, 'data'>>,
  ) {}

  async generateImage(prompt: string): Promise<Buffer | null> {
    try {
      const response = await this.generate(prompt);
      const encoded = z.base64().min(1).safeParse(response.data?.[0]?.b64_json);
      return encoded.success ? Buffer.from(encoded.data, 'base64') : null;
    } catch (error) {
      if (error instanceof APIError) return null;
      throw error;
    }
  }
}
