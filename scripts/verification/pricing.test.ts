import { expect, test } from 'bun:test';
import {
  copyFileSync,
  cpSync,
  mkdtempDisposableSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const repository = join(import.meta.dir, '../..');
const bindings = 'src/inversify.config.ts';
const imageSettings = 'src/ImageSettings.ts';

test.each([
  ['src/GptModelsProvider.ts', 'gpt-6-luna', 'unpriced-chat'],
  [bindings, 'text-embedding-3-small', 'unpriced-embedding'],
  [imageSettings, 'gpt-image-2.6-flare', 'unpriced-image'],
  [imageSettings, 'high', 'medium'],
  [imageSettings, '1024x1024', '1536x1024'],
] as const)(
  'bun check rejects an unpriced replacement in %s: %s to %s',
  (file, priced, unpriced) => {
    using scratch = mkdtempDisposableSync(join(tmpdir(), 'pricing-'));
    const cwd = scratch.path;
    cpSync(join(repository, 'src'), join(cwd, 'src'), { recursive: true });
    copyFileSync(join(repository, 'tsconfig.json'), join(cwd, 'tsconfig.json'));
    symlinkSync(join(repository, 'node_modules'), join(cwd, 'node_modules'), 'dir');

    const path = join(cwd, file);
    const source = readFileSync(path, 'utf8');
    writeFileSync(path, source.replace(`'${priced}'`, `'${unpriced}'`));

    const { exitCode, stdout, stderr } = Bun.spawnSync(
      [process.execPath, 'check', '--no-pretty', bindings],
      { cwd },
    );
    const diagnostics = stdout.toString() + stderr.toString();
    expect(exitCode).toBe(1);
    expect(diagnostics).toMatch(
      new RegExp(`inversify\\.config\\.ts.*TS(?:7053|2551):.*['"]${unpriced}['"]`),
    );
  },
);
