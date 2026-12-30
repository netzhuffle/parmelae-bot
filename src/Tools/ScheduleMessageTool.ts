import { Tool, type ToolRunnableConfig } from '@langchain/core/tools';

import { InvalidReminder } from '../Reminders/ReminderService.js';
import { ToolAnnouncementClaim } from '../ToolCallAnnouncement.js';
import { getToolContext } from '../ToolContext.js';

const NUMERIC_REGEXP = /^\d+$/;
const INPUT_FORMAT =
  'Input should be a comma separated list of “integer amount of seconds in the future”,“message text”.';

export const SCHEDULE_MESSAGE_TOOL_NAME = 'schedule-message';

export class ScheduleMessageTool extends Tool {
  name = SCHEDULE_MESSAGE_TOOL_NAME;
  description = `To schedule a message to send later, for example a reminder. ${INPUT_FORMAT}`;
  override responseFormat = 'content_and_artifact' as const;

  protected async _call(
    arg = '',
    _runManager?: unknown,
    config: ToolRunnableConfig = {},
  ): Promise<[string, ToolAnnouncementClaim | null]> {
    const comma = arg.indexOf(',');
    if (comma < 0 || !NUMERIC_REGEXP.test(arg.slice(0, comma))) {
      return [`Error: Invalid input. ${INPUT_FORMAT}`, null];
    }

    const { reminders, chatId, userId, telegramMessageId } = getToolContext(config);
    let receipt;
    try {
      receipt = await reminders.schedule({
        chatId,
        fromId: userId,
        telegramMessageId,
        seconds: Number(arg.slice(0, comma)),
        text: arg.slice(comma + 1),
      });
    } catch (error) {
      if (error instanceof InvalidReminder) return [`Error: Invalid input. ${error.message}`, null];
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
