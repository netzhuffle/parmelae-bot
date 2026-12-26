import assert from 'node:assert/strict';

import { AIMessage, SystemMessage } from '@langchain/core/messages';
import { StructuredTool, Tool } from '@langchain/core/tools';
import { inject, injectable } from 'inversify';

import { AgentStateGraphFactory } from './AgentStateGraph/AgentStateGraphFactory.js';
import {
  getAiMessageTextChunkContent,
  getLastAiMessageTextContent,
} from './AiMessageTextContent.js';
import { CallbackHandler } from './CallbackHandler.js';
import { Config } from './Config.js';
import { Conversation } from './Conversation.js';
import { DallEService } from './DallEService.js';
import { ErrorService } from './ErrorService.js';
import { MessageModel } from './generated/prisma/models/Message.js';
import { GptModelsProvider } from './GptModelsProvider.js';
import { ChatGptMessage, ChatGptRoles } from './MessageGenerators/ChatGptMessage.js';
import { DallEPromptGenerator } from './MessageGenerators/DallEPromptGenerator.js';
import { EmulatorIdentity } from './MessageGenerators/Identities/EmulatorIdentity.js';
import { Identity } from './MessageGenerators/Identities/Identity.js';
import { IdentityResolverService } from './MessageGenerators/Identities/IdentityResolverService.js';
import { SchiParmelaeIdentity } from './MessageGenerators/Identities/SchiParmelaeIdentity.js';
import { StreamingTextSink } from './StreamingTextSink.js';
import { TelegramService } from './TelegramService.js';
import type { ToolContext } from './ToolContext.js';
import { dateTimeTool } from './Tools/dateTimeTool.js';
import { diceTool } from './Tools/diceTool.js';
import { GoogleSearchToolFactory } from './Tools/GoogleSearchToolFactory.js';
import { GptModelQueryTool } from './Tools/GptModelQueryTool.js';
import { GptModelSetterTool } from './Tools/GptModelSetterTool.js';
import { identityQueryTool } from './Tools/identityQueryTool.js';
import { identitySetterTool } from './Tools/identitySetterTool.js';
import { INTERMEDIATE_ANSWER_TOOL_NAME } from './Tools/IntermediateAnswerTool.js';
import { IntermediateAnswerToolFactory } from './Tools/IntermediateAnswerToolFactory.js';
import { RUN_COMMAND, type RunCommand } from './Tools/minecraftServerCommand.js';
import { SCHEDULE_MESSAGE_TOOL_NAME, ScheduleMessageTool } from './Tools/ScheduleMessageTool.js';
import { ScheduleMessageToolFactory } from './Tools/ScheduleMessageToolFactory.js';
import { WebBrowserToolFactory } from './Tools/WebBrowserToolFactory.js';

export interface ChatGptAgentResponse {
  message: ChatGptMessage;
  toolCallMessageIds: number[];
}

@injectable()
export class ChatGptAgentService {
  private readonly tools: (StructuredTool | Tool)[] = [
    diceTool,
    dateTimeTool,
    identityQueryTool,
    identitySetterTool,
  ];

  constructor(
    private readonly agentStateGraphFactory: AgentStateGraphFactory,
    private readonly models: GptModelsProvider,
    private readonly config: Config,
    private readonly telegramService: TelegramService,
    private readonly dallEService: DallEService,
    private readonly dallEPromptGenerator: DallEPromptGenerator,
    private readonly callbackHandler: CallbackHandler,
    private readonly schiParmelaeIdentity: SchiParmelaeIdentity,
    private readonly emulatorIdentity: EmulatorIdentity,
    private readonly identityResolver: IdentityResolverService,
    private readonly intermediateAnswerToolFactory: IntermediateAnswerToolFactory,
    private readonly scheduleMessageToolFactory: ScheduleMessageToolFactory,
    googleSearchToolFactory: GoogleSearchToolFactory,
    gptModelQueryTool: GptModelQueryTool,
    gptModelSetterTool: GptModelSetterTool,
    webBrowserToolFactory: WebBrowserToolFactory,
    @inject(RUN_COMMAND) private readonly runCommand: RunCommand,
  ) {
    this.tools = [
      ...this.tools,
      googleSearchToolFactory.create(),
      gptModelQueryTool,
      gptModelSetterTool,
      webBrowserToolFactory.create(),
    ];
  }

  async generate(
    message: MessageModel,
    conversation: Conversation,
    announceToolCall: (text: string) => Promise<number | null>,
    identity: Identity,
    streamSink?: StreamingTextSink,
  ): Promise<ChatGptAgentResponse> {
    const tools = this.buildTools(identity, message);
    const attempt = async (retries: number): Promise<ChatGptAgentResponse> => {
      try {
        return await this.getReply(
          message,
          identity.systemPrompt,
          conversation,
          announceToolCall,
          tools,
          streamSink,
        );
      } catch (error) {
        if (retries < 2) {
          await streamSink?.reset();
          return attempt(retries + 1);
        }
        ErrorService.log(error);
        assert(error instanceof Error);
        return {
          message: {
            role: ChatGptRoles.Assistant,
            content: `Fehler: ${error.message}`,
          },
          toolCallMessageIds: [],
        };
      }
    };
    return attempt(0);
  }

  private buildTools(identity: Identity, message: MessageModel): (StructuredTool | Tool)[] {
    const criticalToolNames = new Set([SCHEDULE_MESSAGE_TOOL_NAME, INTERMEDIATE_ANSWER_TOOL_NAME]);
    const conflictingTools: string[] = [];
    const identityTools = identity.tools.filter((tool) => {
      if (!criticalToolNames.has(tool.name)) return true;
      conflictingTools.push(tool.name);
      return false;
    });
    if (conflictingTools.length > 0) {
      console.warn(
        `Identity "${identity.name}" defines tools that conflict with critical system tools: ${conflictingTools.join(', ')}. ` +
          'These will be ignored to prevent system instability.',
      );
    }

    return [
      ...this.tools,
      ...identityTools,
      this.scheduleMessageToolFactory.create(message.chatId, message.fromId),
      this.intermediateAnswerToolFactory.create(message.chatId),
    ];
  }

  private async getReply(
    message: MessageModel,
    systemPrompt: string,
    conversation: Conversation,
    announceToolCall: (text: string) => Promise<number | null>,
    tools: (StructuredTool | Tool)[],
    streamSink?: StreamingTextSink,
  ): Promise<ChatGptAgentResponse> {
    const schedule = tools.find((tool) => tool instanceof ScheduleMessageTool);
    const agent = this.agentStateGraphFactory.create({
      tools,
      schedule,
      llm: this.models.getModel(this.config.gptModel),
      announceToolCall,
    });

    const config = {
      configurable: {
        runCommand: this.runCommand,
        chatId: message.chatId,
        userId: message.fromId,
        telegramService: this.telegramService,
        dallEService: this.dallEService,
        dallEPromptGenerator: this.dallEPromptGenerator,
        identityByChatId: this.config.identityByChatId,
        identities: {
          schiParmelae: this.schiParmelaeIdentity,
          emulator: this.emulatorIdentity,
        },
        identityResolver: this.identityResolver,
      } satisfies ToolContext,
      callbacks: [this.callbackHandler],
    };
    const input = {
      toolCallMessageIds: schedule?.announcementIds ?? [],
      messages: [new SystemMessage(systemPrompt), ...conversation.messages],
    };
    if (!streamSink) {
      const agentOutput = await agent.invoke(input, config);
      const content = getLastAiMessageTextContent(agentOutput.messages);
      assert(content !== null, 'Agent output must include an assistant message.');
      return {
        message: {
          role: ChatGptRoles.Assistant,
          content,
        },
        toolCallMessageIds: agentOutput.toolCallMessageIds,
      };
    }

    let latestState: {
      messages: unknown[];
      toolCallMessageIds: number[];
    } | null = null;
    let streamedAssistantText = '';
    const stream = await agent.stream(input, {
      ...config,
      streamMode: ['messages', 'values'],
    });
    for await (const [mode, payload] of stream) {
      if (mode === 'messages') {
        const [messageChunk] = payload;
        if (!AIMessage.isInstance(messageChunk)) {
          continue;
        }
        const textChunk = getAiMessageTextChunkContent(messageChunk);
        if (textChunk.length > 0) {
          streamedAssistantText += textChunk;
          void streamSink.appendText(textChunk);
        }
        continue;
      }
      if (mode === 'values') {
        latestState = payload;
      }
    }

    assert(latestState, 'Agent stream must produce a final values payload.');
    const content = getLastAiMessageTextContent(latestState.messages) ?? streamedAssistantText;
    assert(content.length > 0, 'Agent stream must end with assistant text.');
    return {
      message: {
        role: ChatGptRoles.Assistant,
        content,
      },
      toolCallMessageIds: latestState.toolCallMessageIds,
    };
  }
}
