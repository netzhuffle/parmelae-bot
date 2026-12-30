import { expect } from 'bun:test';

// Bun types asymmetric matchers as any. Only pass them back to expect.
export const match: {
  stringContaining(text: string): unknown;
  any(constructor: StringConstructor | NumberConstructor): unknown;
} = expect;
