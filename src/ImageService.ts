import { BadRequestError } from 'openai';
import type { ImagesResponse } from 'openai/resources/images';
import { z } from 'zod';

const encodedImage = z.base64().min(1);

export class ImageService {
  constructor(
    private readonly generate: (prompt: string) => Promise<Pick<ImagesResponse, 'data'>>,
  ) {}

  async generateImage(prompt: string): Promise<Buffer | null> {
    try {
      const response = await this.generate(prompt);
      return Buffer.from(encodedImage.parse(response.data?.[0]?.b64_json), 'base64');
    } catch (error) {
      if (
        error instanceof BadRequestError &&
        (error.param === 'prompt' ||
          error.code === 'moderation_blocked' ||
          error.code === 'content_policy_violation')
      )
        return null;
      throw error;
    }
  }
}
