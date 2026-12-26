import { ChatOpenAI, ChatOpenAIFields } from '@langchain/openai';
import { OpenAIEmbeddings } from '@langchain/openai';

import { NotExhaustiveSwitchError } from './NotExhaustiveSwitchError.js';

export const GptModels = {
  /** Cheap model to use in most cases. Needs text & image inputs, text outputs, function calling. */
  Cheap: 'gpt-6-luna',
  /** Advanced model to use only for especially difficult tasks. Needs text & image inputs, text outputs, function calling. */
  Advanced: 'gpt-6.1-terra',
} as const;

const maxRetriesPerModelRequest = 2;

export const GptModelsSettings = {
  [GptModels.Cheap]: {
    model: GptModels.Cheap + '/openai',
    useResponsesApi: true,
    streaming: true,
    maxRetries: maxRetriesPerModelRequest,
    reasoning: { effort: 'low' },
    verbosity: 'low',
  },
  [GptModels.Advanced]: {
    model: GptModels.Advanced + '/openai',
    useResponsesApi: true,
    streaming: true,
    maxRetries: maxRetriesPerModelRequest,
    reasoning: { effort: 'low' },
    verbosity: 'low',
  },
} satisfies Record<GptModel, ChatOpenAIFields>;

export type GptModel = (typeof GptModels)[keyof typeof GptModels];

export class GptModelsProvider {
  public readonly cheap: ChatOpenAI;
  /** LangChain chat model of an advanced, more expensive model reserved for harder tasks. */
  public readonly advanced: ChatOpenAI;
  public readonly embeddings: OpenAIEmbeddings;

  constructor(models: { cheap: ChatOpenAI; advanced: ChatOpenAI; embeddings: OpenAIEmbeddings }) {
    this.cheap = models.cheap;
    this.advanced = models.advanced;
    this.embeddings = models.embeddings;
  }

  getModel(model: GptModel): ChatOpenAI {
    switch (model) {
      case GptModels.Cheap:
        return this.cheap;
      case GptModels.Advanced:
        return this.advanced;
      default:
        throw new NotExhaustiveSwitchError(model);
    }
  }
}
