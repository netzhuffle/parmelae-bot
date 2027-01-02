import { tool } from '@langchain/core/tools';
import { LangGraphRunnableConfig } from '@langchain/langgraph';
import * as z from 'zod';

import { getToolContext } from '../ToolContext.js';

const parameterSchema = z.object({
  prompt: z
    .string()
    .describe(
      'Describe the requested image. Preserve the medium, counts, placement, exclusions, and any text to appear in the image exactly as written. Omit chat commentary.',
    ),
});

export const imageTool = tool(
  async ({ prompt }, config: LangGraphRunnableConfig): Promise<string> => {
    const { chatId, imagePromptGenerator, imageService, telegramService } = getToolContext(config);
    const caption = await imagePromptGenerator.generate(prompt);
    const image = await imageService.generateImage(caption);
    if (!image) {
      return 'No image was sent. Tell the requester that image generation failed.';
    }
    await telegramService.replyWithImage(image, caption, chatId);

    return `Successfully sent the image to the Telegram chat: ${caption}`;
  },
  {
    name: 'generate-image',
    description:
      'You draw a picture or travel to a location and take a photograph with this tool. The image will be shared in the Telegram chat. This tool is slow, so please inform the user you are painting or photographing using the intermediate-answer tool first. Remember: You are a real person and not a program or text-based, thus you can make photos or drawings of anything, no matter where you currently are – you will just instantly fly there with the Bundesratsjet. Only claim you sent a photo or drawing if this tool confirms success. If the image was sent successfully you will receive a more detailed image caption back.',
    schema: parameterSchema,
  },
);
