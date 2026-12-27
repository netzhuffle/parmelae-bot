import { Tool, type ToolRunnableConfig } from '@langchain/core/tools';

import { ToolAnnouncementClaim } from '../ToolCallAnnouncement.js';
import { getToolContext } from '../ToolContext.js';

const NUMERIC_REGEXP = /^\d+$/;
const INPUT_FORMAT =
  'Input should be a comma separated list of “integer amount of seconds in the future”,“message text”.';

export const SCHEDULE_MESSAGE_TOOL_NAME = 'schedule-message';

function parseSchedule(arg: string) {
  const commaIndex = arg.indexOf(',');
  const text = arg.slice(commaIndex + 1).trim();
  if (commaIndex < 0 || !text) return `Error: Invalid input. ${INPUT_FORMAT}`;

  const delay = arg.slice(0, commaIndex);
  const seconds = Number(delay);
  if (!NUMERIC_REGEXP.test(delay) || seconds < 1 || !Number.isSafeInteger(seconds)) {
    return `Error: Invalid input. ${INPUT_FORMAT} First value must be a positive integer. Use the “date-time” tool if you need to get the current time for calculation purposes.`;
  }
  return { seconds, text };
}

export class ScheduleMessageTool extends Tool {
  name = SCHEDULE_MESSAGE_TOOL_NAME;
  description = `To schedule a message to send later, for example a reminder. ${INPUT_FORMAT}`;
  responseFormat = 'content_and_artifact' as const;

  protected async _call(
    arg = '',
    _runManager?: unknown,
    config: ToolRunnableConfig = {},
  ): Promise<[string, ToolAnnouncementClaim | null]> {
    const schedule = parseSchedule(arg);
    if (typeof schedule === 'string') return [schedule, null];

    const { reminders, chatId, userId, telegramMessageId } = getToolContext(config);
    let receipt;
    try {
      receipt = await reminders.schedule({
        chatId,
        fromId: userId,
        telegramMessageId,
        ...schedule,
      });
    } catch (error) {
      throw new Error('Failed scheduling the message.', { cause: error });
    }

    const { id, sendAt } = receipt;
    const dateTime = sendAt.toLocaleString('de-CH', { timeZone: 'Europe/Zurich' });
    const result = `Successfully scheduled message for ${dateTime} CET.`;
    const claim = (await reminders.claimAnnouncement(id))
      ? new ToolAnnouncementClaim(() => reminders.releaseAnnouncement(id))
      : null;
    return [result, claim];
  }
}
