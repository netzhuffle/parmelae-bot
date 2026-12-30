import { expect, it } from 'bun:test';

import { randomElement } from './randomElement.js';

it('returns the only element even when it is falsy', () => {
  expect(randomElement([0])).toBe(0);
});

it('rejects an empty selection', () => {
  expect(() => randomElement([])).toThrow();
});
