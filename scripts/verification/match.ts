import { expect } from 'bun:test';
import assert from 'node:assert/strict';

// Bun types asymmetric matchers as any. Only pass them back to expect.
export const match: {
  stringContaining(text: string): unknown;
  any(constructor: StringConstructor | NumberConstructor): unknown;
} = expect;

export function itemAt<T>(items: readonly T[], index: number): T {
  const item = items.at(index);
  assert(item !== undefined, `Expected an item at index ${index}, got ${items.length} items`);
  return item;
}
