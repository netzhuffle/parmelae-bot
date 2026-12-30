import { describe, it, expect, mock, spyOn } from 'bun:test';
import assert from 'node:assert/strict';

import { AIMessage, AIMessageChunk, ToolMessage } from '@langchain/core/messages';
import { RunnableLambda } from '@langchain/core/runnables';
import { ChatOpenAI } from '@langchain/openai';
import { TelegramError } from 'telegraf';

import { AgentStateGraphFactory } from '../AgentStateGraph/AgentStateGraphFactory.js';
import { ModelNodeFactory } from '../AgentStateGraph/ModelNodeFactory.js';
import { ToolCallAnnouncementNodeFactory } from '../AgentStateGraph/ToolCallAnnouncementNodeFactory.js';
import { ToolResponsePersistenceNodeFactory } from '../AgentStateGraph/ToolResponsePersistenceNodeFactory.js';
import { ToolsNodeFactory } from '../AgentStateGraph/ToolsNodeFactory.js';
import { ErrorService } from '../ErrorService.js';
import { createTestToolConfig } from '../Fakes/createTestToolConfig.js';
import type { MessageRepository } from '../Repositories/MessageRepository.js';
import type { ToolContext } from '../ToolContext.js';
import { dateTimeTool } from './dateTimeTool.js';
import { ScheduleMessageTool } from './ScheduleMessageTool.js';

const receipt = { id: 5, sendAt: new Date('2024-01-15T12:01:00Z'), created: true };
const request = { chatId: 456n, userId: 789n, telegramMessageId: 123 };
const input = '60,  Meet Bob, outside  ';
const success = 'Successfully scheduled message for 15.1.2024, 13:01:00 CET.';

function createConfig() {
  let claimed = false;
  const reminders = {
    schedule: mock<ToolContext['reminders']['schedule']>(async () => receipt),
    claimAnnouncement: async () => {
      if (claimed) return false;
      claimed = true;
      return true;
    },
    releaseAnnouncement: async () => {
      claimed = false;
    },
  };
  const { configurable } = createTestToolConfig({ ...request, reminders });
  return { config: { configurable: { ...configurable } }, reminders };
}

describe('ScheduleMessageTool', () => {
  it('passes the requester and full text and confirms the stored deadline', async () => {
    const { config, reminders } = createConfig();
    const tool = new ScheduleMessageTool();
    expect(await tool.invoke(input, config)).toBe(success);
    expect(reminders.schedule.mock.calls).toEqual([
      [
        {
          chatId: 456n,
          fromId: 789n,
          telegramMessageId: 123,
          text: '  Meet Bob, outside  ',
          seconds: 60,
        },
      ],
    ]);
  });

  it.each(['', '60', '-1,test', '1.5,test', '1e2,test'])(
    'rejects invalid input %s',
    async (arg) => {
      const { config, reminders } = createConfig();
      expect(await new ScheduleMessageTool().invoke(arg, config)).toContain(
        'Error: Invalid input.',
      );
      expect(reminders.schedule).not.toHaveBeenCalled();
    },
  );

  it('announces and persists only successful claims in order while returning every output', async () => {
    const { config, reminders } = createConfig();
    reminders.schedule.mockRejectedValueOnce(new Error('Database error'));
    const announcements: string[] = [];
    const updateToolCalls = mock<MessageRepository['updateToolCalls']>(async () => undefined);
    const graph = createGraph(
      async (text) => {
        announcements.push(text);
        return announcements.length;
      },
      updateToolCalls,
      [
        [call('failed')],
        [
          call('first'),
          { id: 'time', name: 'date-time', args: {} },
          call('duplicate'),
          call('invalid', '-1,x'),
        ],
      ],
    );

    const output = await graph.invoke({ messages: [], toolCallMessageIds: [] }, config);
    const results = output.messages.filter((message) => ToolMessage.isInstance(message));
    expect(results.map((message) => message.tool_call_id)).toEqual([
      'failed',
      'first',
      'time',
      'duplicate',
      'invalid',
    ]);
    const [failed, first, time, duplicate, invalid] = results.map((message) => message.content);
    expect(failed).toMatch(/Failed scheduling the message\./);
    expect(first).toBe(success);
    assert(typeof time === 'string');
    expect(time).toContain('Switzerland');
    expect(duplicate).toBe(success);
    expect(invalid).toMatch(/Error: Invalid input\./);
    expect(announcements).toEqual([`[schedule-message: {input: ${input}}]\n[date-time]`]);
    expect(output.toolCallMessageIds).toEqual([1]);
    expect(updateToolCalls.mock.calls).toEqual([
      [
        1,
        [call('first'), { id: 'time', name: 'date-time', args: {} }],
        [
          { toolCallId: 'first', text: success },
          { toolCallId: 'time', text: time },
        ],
      ],
    ]);
  });

  it.each([
    [new TelegramError({ error_code: 429, description: 'Slow down' }), true],
    [new TelegramError({ error_code: 502, description: 'Bad gateway' }), false],
    [new Error('Connection lost after send'), false],
  ] as const)('only releases the claim after a definite rejection %s', async (failure, retry) => {
    const { config } = createConfig();
    const announce = mock(async () => 789);
    announce.mockRejectedValueOnce(failure);
    const updateToolCalls = mock<MessageRepository['updateToolCalls']>(async () => undefined);
    const log = spyOn(ErrorService, 'log').mockImplementation(() => undefined);
    const run = () =>
      createGraph(announce, updateToolCalls, [[call('first')]]).invoke(
        { messages: [], toolCallMessageIds: [] },
        config,
      );
    try {
      if (retry) {
        expect(
          (await run()).messages.find((message) => ToolMessage.isInstance(message))?.content,
        ).toBe(success);
      } else {
        await expect(run()).rejects.toThrow(failure.message);
      }
      const output = await run();
      expect(output.messages.find((message) => ToolMessage.isInstance(message))?.content).toBe(
        success,
      );
      expect(announce).toHaveBeenCalledTimes(retry ? 2 : 1);
      expect(output.toolCallMessageIds).toEqual(retry ? [789] : []);
    } finally {
      log.mockRestore();
    }
  });
});

function call(id: string, value = input) {
  return { id, name: 'schedule-message', args: { input: value } };
}

function createGraph(
  announceToolCall: (text: string) => Promise<number>,
  updateToolCalls: MessageRepository['updateToolCalls'],
  batches: AIMessage['tool_calls'][],
) {
  const factory = new AgentStateGraphFactory(
    new ModelNodeFactory(),
    new ToolsNodeFactory(),
    new ToolCallAnnouncementNodeFactory(),
    new ToolResponsePersistenceNodeFactory({ updateToolCalls }),
  );
  const llm = new ChatOpenAI({ apiKey: 'fake-key' });
  spyOn(llm, 'bindTools').mockReturnValue(
    RunnableLambda.from(
      async () => new AIMessageChunk({ content: '', tool_calls: batches.shift() }),
    ),
  );
  return factory.create({
    tools: [new ScheduleMessageTool(), dateTimeTool],
    announceAfterExecution: new Set(['schedule-message']),
    llm,
    announceToolCall,
  });
}
