import assert from 'assert';

export function randomElement<T>(items: readonly T[]): T {
  const item = items.at(Math.floor(Math.random() * items.length));
  assert(item !== undefined, 'Expected a random element from a nonempty collection');
  return item;
}
