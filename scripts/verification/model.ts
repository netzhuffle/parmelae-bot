import { z } from 'zod';

const toolSchema = z.strictObject({
  name: z.string().min(1),
  arguments: z.record(z.string(), z.json()),
});
const options = {
  optional: z.boolean().optional(),
  repeat: z.boolean().optional(),
};
export const responseSchema = z.union([
  z
    .strictObject({
      chunks: z.array(z.string()).min(1),
      interrupt: z.string().min(1).optional(),
      delays: z.array(z.int().nonnegative()).optional(),
      ...options,
    })
    .refine(
      ({ chunks, delays }) => !delays || delays.length === chunks.length,
      'Supply one delay per chunk',
    ),
  z.strictObject({ error: z.string().min(1), ...options }),
  z.strictObject({
    tool: z.union([toolSchema, z.array(toolSchema).min(1)]),
    ...options,
  }),
]);
export type ResponseScript = z.infer<typeof responseSchema>;
const stepSchema = z.union([responseSchema, z.strictObject({ hold: z.literal(true) })]);
export type Step = z.infer<typeof stepSchema>;
export const planSchema = z
  .array(stepSchema)
  .min(1)
  .refine(
    (steps) =>
      steps.slice(0, -1).every((step) => 'hold' in step || (!step.repeat && !step.optional)),
    'Only the last model response can be optional or repeatable',
  );

const requestSchema = z.looseObject({
  model: z.string(),
  stream: z.literal(true),
  input: z.array(z.looseObject({ role: z.string().optional(), type: z.string().optional() })),
  tools: z.array(z.looseObject({ name: z.string() })).default([]),
});
export const turnSchema = z.object({
  id: z.int(),
  at: z.number(),
  request: requestSchema,
  response: responseSchema.optional(),
});
type Turn = z.infer<typeof turnSchema>;

function stream(id: number, model: string, script: ResponseScript) {
  if ('error' in script)
    return Response.json({ error: { message: script.error } }, { status: 400 });
  const response = { model, id: 'resp_' + id, output: [] };
  const output =
    'tool' in script
      ? [script.tool].flat().flatMap((tool, index) => {
          const suffix = index === 0 ? String(id) : id + '_' + (index + 1);
          return [
            {
              type: 'response.output_item.added',
              output_index: index,
              item: {
                type: 'function_call',
                id: 'fc_' + suffix,
                name: tool.name,
                arguments: '',
                call_id: 'call_' + suffix,
              },
            },
            {
              type: 'response.function_call_arguments.delta',
              output_index: index,
              delta: JSON.stringify(tool.arguments),
            },
          ];
        })
      : [
          {
            type: 'response.output_item.added',
            output_index: 0,
            item: { type: 'message', role: 'assistant', content: [], id: 'msg_' + id },
          },
          ...script.chunks.map((delta) => ({
            type: 'response.output_text.delta',
            delta,
            content_index: 0,
            output_index: 0,
          })),
        ];
  const usage = {
    input_tokens: 10,
    input_tokens_details: { cached_tokens: 3, cache_write_tokens: 2 },
    output_tokens: 1,
    total_tokens: 11,
  };
  const events = [
    { type: 'response.created', response },
    ...output,
    'interrupt' in script && script.interrupt
      ? { type: 'error', error: { message: script.interrupt } }
      : { type: 'response.completed', response: { ...response, usage } },
  ];
  const encode = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      for (const [index, event] of events.entries()) {
        const delay = 'delays' in script && script.delays?.[index - 2];
        // oxlint-disable-next-line no-await-in-loop -- Each chunk follows the previous chunk on the virtual clock.
        if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
        controller.enqueue(
          encode.encode('event: ' + event.type + '\ndata: ' + JSON.stringify(event) + '\n\n'),
        );
      }
      controller.close();
    },
  });
  return new Response(body, { headers: { 'Content-Type': 'text/event-stream' } });
}

export class Model {
  readonly turns: Turn[] = [];
  private pending: Step[] = [];
  manual = false;

  constructor(
    private readonly record: (turn: Turn) => void,
    private readonly hold: (id: number) => Promise<ResponseScript>,
  ) {}

  plan(steps: Step[]) {
    this.check();
    this.pending = steps;
  }

  check() {
    const next = this.pending.at(0);
    if (next && ('hold' in next || !next.optional)) {
      throw new Error(
        `Unused model response for turn ${this.turns.length + 1}: ${JSON.stringify(next)}`,
      );
    }
  }

  async fetch(req: Request): Promise<Response> {
    const request = requestSchema.parse(await req.json());
    const id = this.turns.length + 1;
    const step = this.pending.shift();
    const turn: Turn = { id, at: Date.now(), request };
    this.turns.push(turn);
    if (step && !('hold' in step)) {
      turn.response = step;
      if (step.repeat) this.pending.push({ ...step, optional: true });
    }
    this.record(turn);
    if (!turn.response) {
      if (!step && !this.manual) throw new Error('Unexpected model request for turn ' + id);
      turn.response = await this.hold(id);
    }
    return stream(id, request.model, turn.response);
  }
}
