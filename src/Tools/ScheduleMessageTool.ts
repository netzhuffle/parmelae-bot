import type { ToolCall } from '@langchain/core/messages/tool';
import { Tool } from '@langchain/core/tools';

import { ErrorService } from '../ErrorService.js';
import { ScheduledMessageRepository } from '../Repositories/ScheduledMessageRepository.js';
import { ScheduledMessageService } from '../ScheduledMessageService.js';

const NUMERIC_REGEXP = /^\d+$/;

const MILLISECONDS_IN_SECOND = 1000;

export const SCHEDULE_MESSAGE_TOOL_NAME = 'schedule-message';

function parseSchedule(arg: string) {
  const commaIndex = arg.indexOf(',');
  if (commaIndex < 0) {
    return 'Error: Invalid input. Input should be a comma separated list of "integer amount of seconds in the future","message text".';
  }

  const firstArgument = arg.slice(0, commaIndex);
  if (!NUMERIC_REGEXP.test(firstArgument)) {
    return 'Error: Invalid input. Input should be a comma separated list of "integer amount of seconds in the future","message text". First value must be a positive integer. Use the "date-time" tool if you need to get the current time for calculation purposes.';
  }
  const seconds = parseInt(firstArgument);

  const message = arg.slice(commaIndex + 1).trim();

  const key = `${seconds},${message}`;
  return { seconds, message, key };
}

export class ScheduleMessageTool extends Tool {
  private readonly confirmations = new Map<string, { result: string; announcementId?: number }>();

  name = SCHEDULE_MESSAGE_TOOL_NAME;

  description =
    'To schedule a message to send later, by example a reminder. Input should be a comma separated list of "integer amount of seconds in the future","message text".';

  constructor(
    private readonly repository: ScheduledMessageRepository,
    private readonly service: ScheduledMessageService,
    private readonly chatId: bigint,
    private readonly fromId: bigint,
  ) {
    super();
  }

  get announcementIds(): number[] {
    const ids = new Set<number>();
    for (const { announcementId } of this.confirmations.values()) {
      if (announcementId !== undefined) ids.add(announcementId);
    }
    return [...ids];
  }

  hasAnnouncement(call: ToolCall): boolean {
    return this.getConfirmation(call)?.announcementId !== undefined;
  }

  recordAnnouncement(call: ToolCall, messageId: number): void {
    const confirmation = this.getConfirmation(call);
    if (confirmation) confirmation.announcementId ??= messageId;
  }

  private getConfirmation({ name, args }: ToolCall) {
    if (name !== this.name || typeof args?.input !== 'string') return undefined;
    const schedule = parseSchedule(args.input);
    return typeof schedule === 'string' ? undefined : this.confirmations.get(schedule.key);
  }

  protected async _call(arg: string): Promise<string> {
    const schedule = parseSchedule(arg);
    if (typeof schedule === 'string') return schedule;
    const { seconds, message, key } = schedule;
    const confirmation = this.confirmations.get(key);
    if (confirmation) return confirmation.result;

    const date = new Date();
    date.setSeconds(date.getSeconds() + seconds);
    try {
      const scheduledMessage = await this.repository.create(
        date,
        message,
        this.chatId,
        this.fromId,
      );
      this.service.scheduleDelivery(scheduledMessage, seconds * MILLISECONDS_IN_SECOND);
    } catch (e) {
      ErrorService.log(e);
      return 'Error: Failed scheduling the message.';
    }

    const dateTime = date.toLocaleString('de-CH', {
      timeZone: 'Europe/Zurich',
    });
    const result = `Successfully scheduled message for ${dateTime} CET.`;
    this.confirmations.set(key, { result });
    return result;
  }
}
