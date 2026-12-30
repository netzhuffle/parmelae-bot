import { z } from 'zod';

const methodSchema = z.enum(['GET', 'POST']);
const urlSchema = z.url({ protocol: /^https?$/, normalize: true });
const endpoint = {
  url: urlSchema,
  method: methodSchema.optional(),
  status: z.int().min(200).max(599).optional(),
  contentType: z
    .string()
    .regex(/^[^\r\n]+$/)
    .optional(),
};
const stepSchema = z.union([
  z.strictObject({ ...endpoint, json: z.json() }),
  z.strictObject({ ...endpoint, html: z.string() }),
  z.strictObject({ ...endpoint, base64: z.base64() }),
]);
export const externalPlanSchema = z.array(stepSchema).min(1);
export type ExternalPlan = z.infer<typeof externalPlanSchema>;

const response = { status: z.int(), contentType: z.string() };
export const externalCallsSchema = z.array(
  z.object({
    at: z.number(),
    method: methodSchema,
    url: urlSchema,
    body: z.json().optional(),
    response: z.union([
      z.object({ ...response, json: z.json() }),
      z.object({ ...response, html: z.string() }),
      z.object({ ...response, base64: z.base64() }),
    ]),
  }),
);

type ExternalCall = z.infer<typeof externalCallsSchema>[number];

export class External {
  readonly calls: ExternalCall[] = [];
  private pending: ExternalPlan = [];

  constructor(private readonly record: (call: ExternalCall) => void) {}

  plan(steps: ExternalPlan) {
    this.check();
    this.pending = steps;
  }

  check() {
    const next = this.pending.at(0);
    if (next) throw new Error('Unused external response for ' + next.url);
  }

  async fetch(request: Request): Promise<Response> {
    const step = this.pending.shift();
    const { url, method } = request;
    const detail = `Unexpected external request ${method} ${url}`;
    if (!step) throw new Error(detail);
    const { method: expectedMethod = 'GET', url: expectedUrl, status = 200, ...payload } = step;
    if (url !== expectedUrl || method !== expectedMethod) {
      throw new Error(`${detail}, expected ${expectedMethod} ${expectedUrl}`);
    }
    const contentType =
      payload.contentType ??
      ('json' in payload
        ? 'application/json'
        : 'html' in payload
          ? 'text/html'
          : 'application/octet-stream');
    const call: ExternalCall = {
      at: Date.now(),
      method: methodSchema.parse(method),
      url,
      response: { ...payload, status, contentType },
    };
    this.calls.push(call);
    if (request.body) call.body = z.json().parse(await request.json());
    this.record(call);
    const data =
      'json' in payload
        ? JSON.stringify(payload.json)
        : 'html' in payload
          ? payload.html
          : Buffer.from(payload.base64, 'base64');
    return new Response(data, { status, headers: { 'content-type': contentType } });
  }
}
