import { expect, test } from 'bun:test';

import { dependencyVersions } from '../dependency-versions.js';

const declared = { zod: '^4.4.3', '@types/bun': '1.5.0' };

const now = Date.parse('2026-12-23T12:00:00Z');
const policy = '[install]\nminimumReleaseAge = "3d"';
const old = '2026-12-20T12:00:00Z';
const young = '2026-12-20T12:00:01Z';

async function metadata(name: string) {
  const time = {
    '4.10.0': old,
    '4.9.0': old,
    '5.0.0': old,
    '6.0.0': young,
    '7.0.0-beta.1': old,
    '8.0.0': 'invalid',
  };
  return {
    'dist-tags': { latest: '6.0.0' },
    versions: Object.fromEntries(
      [...Object.keys(time), '9.0.0'].map((version) => [version, { name, version }]),
    ),
    time,
  };
}

test('reports npm latest, highest eligible stable and highest eligible within the declared major', async () => {
  expect(await dependencyVersions(declared, ['zod'], policy, now, metadata)).toEqual([
    {
      Package: 'zod',
      Declared: '^4.4.3',
      Latest: '6.0.0',
      Eligible: '5.0.0',
      'In range': '4.10.0',
    },
  ]);
});

test('an exact scoped exception applies only to the selected package and release', async () => {
  const config = policy + '\nminimumReleaseAgeExcludes = ["@types/bun@1.5.0"]';
  const rows = await dependencyVersions(declared, ['@types/bun', 'zod'], config, now, async () => ({
    'dist-tags': { latest: '1.5.1' },
    versions: { '1.5.0': {}, '1.5.1': {} },
    time: { '1.5.0': young, '1.5.1': young },
  }));
  expect(rows.map((row) => [row.Package, row.Eligible])).toEqual([
    ['@types/bun', '1.5.0'],
    ['zod', 'none'],
  ]);
});

test('includes all declared packages by default and excludes undated releases', async () => {
  const rows = await dependencyVersions(declared, [], policy, now, async () => ({
    'dist-tags': { latest: '4.10.0' },
    versions: { '4.10.0': {} },
  }));
  expect(rows.map((row) => row.Package)).toEqual(Object.keys(declared));
  expect(rows.every((row) => row.Eligible === 'none' && row['In range'] === 'none')).toBe(true);
});

test('rejects unknown dependency filters', async () => {
  await expect(dependencyVersions(declared, ['@types/*'], policy, now, metadata)).rejects.toThrow();
});
