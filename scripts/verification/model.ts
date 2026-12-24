import { z } from 'zod';

const options = {
  optional: z.boolean().optional(),
  repeat: z.boolean().optional(),
};
export const responseSchema = z.union([
  z.strictObject({ chunks: z.array(z.string()).min(1), ...options }),
  z.strictObject({
    tool: z.strictObject({ name: z.string().min(1), arguments: z.record(z.string(), z.json()) }),
    ...options,
  }),
]);
export type ResponseScript = z.infer<typeof responseSchema>;
export const planSchema = z
  .array(responseSchema)
  .min(1)
  .refine(
    (steps) => steps.slice(0, -1).every((step) => !step.repeat && !step.optional),
    'Only the last model response can be optional or repeatable',
  );

// Keep all request fields, including provider options and tool definitions.
const requestSchema = z.looseObject({
  model: z.string(),
  stream: z.literal(true),
  input: z.array(z.looseObject({ role: z.string().optional(), type: z.string().optional() })),
  tools: z.array(z.looseObject({ name: z.string() })),
});
export const turnSchema = z.object({
  id: z.int(),
  at: z.number(),
  request: requestSchema,
  response: responseSchema.optional(),
});
type Turn = z.infer<typeof turnSchema>;

function stream(id: number, model: string, script: ResponseScript) {
  const response = { model, id: 'resp_' + id, output: [] };
  const item =
    'tool' in script
      ? {
          type: 'function_call',
          id: 'fc_' + id,
          name: script.tool.name,
          arguments: '',
          call_id: 'call_' + id,
        }
      : { type: 'message', role: 'assistant', content: [], id: 'msg_' + id };
  const deltas =
    'tool' in script
      ? [
          {
            type: 'response.function_call_arguments.delta',
            output_index: 0,
            delta: JSON.stringify(script.tool.arguments),
          },
        ]
      : script.chunks.map((delta) => ({
          type: 'response.output_text.delta',
          delta,
          content_index: 0,
          output_index: 0,
        }));
  const events = [
    { type: 'response.created', response },
    { type: 'response.output_item.added', item, output_index: 0 },
    ...deltas,
    { type: 'response.completed', response },
  ];
  return new Response(
    events
      .map((event) => 'event: ' + event.type + '\ndata: ' + JSON.stringify(event) + '\n\n')
      .join(''),
    {
      headers: { 'Content-Type': 'text/event-stream' },
    },
  );
}

export class Model {
  readonly turns: Turn[] = [];
  private pending: ResponseScript[] = [];

  constructor(
    private readonly record: (turn: Turn) => void,
    private readonly fail: (detail: string) => void,
  ) {}

  plan(steps: ResponseScript[]) {
    this.check();
    this.pending = steps;
  }

  check() {
    const next = this.pending[0];
    if (next && !next.optional) {
      throw new Error(
        `Unused model response for turn ${this.turns.length + 1}: ${JSON.stringify(next)}`,
      );
    }
  }

  fetch = async (input: string | Request | URL, init?: RequestInit): Promise<Response> => {
    try {
      const req =
        input instanceof Request ? new Request(input, init) : new Request(String(input), init);
      if (req.url !== 'https://ai-gateway.helicone.ai/v1/responses' || req.method !== 'POST') {
        throw new Error('Blocked fetch ' + req.method + ' ' + req.url);
      }
      const request = requestSchema.parse(await req.json());
      const id = this.turns.length + 1;
      const response = this.pending.shift();
      const turn = { id, at: Date.now(), request, response };
      this.turns.push(turn);
      this.record(turn);
      if (!response) throw new Error('Unexpected model request for turn ' + id);
      if (response.repeat) this.pending.push({ ...response, optional: true });
      return stream(id, request.model, response);
    } catch (error) {
      this.fail(String(error));
      throw error;
    }
  };
}
