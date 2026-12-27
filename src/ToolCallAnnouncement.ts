import type { ToolCall } from '@langchain/core/messages/tool';
import { TelegramError } from 'telegraf';

import { ErrorService } from './ErrorService.js';
import { INTERMEDIATE_ANSWER_TOOL_NAME } from './Tools/IntermediateAnswerTool.js';

export type AnnounceToolCall = (
  text: string,
  releaseOnRejection?: () => Promise<void>,
) => Promise<number | null>;

export class ToolAnnouncementClaim {
  constructor(readonly release: () => Promise<void>) {}
}

export function isTelegramRejection(error: unknown): boolean {
  return error instanceof TelegramError && error.code >= 400 && error.code < 500;
}

export async function sendToolCallAnnouncement(
  announce: AnnounceToolCall,
  text: string,
  claims: ToolAnnouncementClaim[],
): Promise<number | null> {
  if (!claims.length) return announce(text);
  const release = async () => {
    await Promise.all(claims.map((claim) => claim.release()));
  };
  try {
    return await announce(text, release);
  } catch (error) {
    if (!isTelegramRejection(error)) throw error;
    ErrorService.log(error);
    await release();
    return null;
  }
}

export function formatToolCallAnnouncement(
  calls: ToolCall[],
  format: 'plain' | 'quoted' = 'plain',
): string {
  return calls
    .filter(({ name }) => name !== INTERMEDIATE_ANSWER_TOOL_NAME)
    .map(({ name, args }) => {
      const parameters = Object.entries(args ?? {})
        .filter(([, value]) => value !== null && value !== false && value !== '')
        .map(([key, value]) => {
          const text =
            format === 'quoted' && typeof value === 'string'
              ? JSON.stringify(value)
              : String(value);
          return `${key}: ${text}`;
        })
        .join(', ');
      return parameters ? `[${name}: {${parameters}}]` : `[${name}]`;
    })
    .join('\n');
}
