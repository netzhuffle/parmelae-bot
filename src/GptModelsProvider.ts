import type { ChatOpenAI, ChatOpenAIFields, OpenAIEmbeddings } from '@langchain/openai';

export const GptModels = {
  Luna: 'gpt-6-luna',
  Terra: 'gpt-6.1-terra',
  Sol: 'gpt-6.2-sol',
  Astra: 'gpt-6.3-astra',
} as const;

export type GptModel = (typeof GptModels)[keyof typeof GptModels];
export const gptModelIds = Object.values(GptModels);

export const GptModelsSettings = {
  useResponsesApi: true,
  streaming: true,
  maxRetries: 2,
  modelKwargs: { reasoning: { effort: 'low' } },
  verbosity: 'low',
} satisfies ChatOpenAIFields;

export class GptModelsProvider {
  constructor(
    private readonly models: ReadonlyMap<GptModel, ChatOpenAI>,
    public readonly embeddings: OpenAIEmbeddings,
  ) {}

  getModel(model: GptModel): ChatOpenAI {
    const client = this.models.get(model);
    if (!client) throw new Error(`Unknown GPT model: ${model}`);
    return client;
  }
}
