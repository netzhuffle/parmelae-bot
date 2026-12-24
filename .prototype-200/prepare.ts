import { mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';

const changes: Record<string, readonly [string, string][]> = {
  'TelegramService': [
    ["import assert from 'node:assert/strict';", "import assert from 'node:assert/strict';\nimport type { Controls } from './controls.ts';"],
    ['private readonly replyToMessageId?: number,', 'private readonly controls: Controls,\n    private readonly replyToMessageId?: number,'],
    ['private readonly messageService: TelegramMessageService,', 'private readonly messageService: TelegramMessageService,\n    private readonly controls: Controls,'],
    ['      chatId,\n      draftId,\n      replyToMessageId,', '      chatId,\n      draftId,\n      this.controls,\n      replyToMessageId,'],
    ['Date.now()', 'this.controls.now()'],
    ['= setTimeout(', '= this.controls.setTimeout('],
    ['clearTimeout(this.draftWaitTimeout)', 'this.controls.clearTimeout(this.draftWaitTimeout)'],
    ['ReturnType<typeof setTimeout>', 'number'],
  ],
  'ScheduledMessageService': [
    ['private readonly telegram: TelegramService,', 'private readonly telegram: TelegramService,\n    private readonly controls: Controls,'],
    ['Date.now()', 'this.controls.now()'],
    ['        setTimeout(', '        this.controls.setTimeout('],
  ],
  'Tools/ScheduleMessageTool': [
    ['private readonly fromId: bigint,', 'private readonly fromId: bigint,\n    private readonly controls: Controls,'],
    ['new Date()', 'new Date(this.controls.now())'],
    ['      setTimeout(', '      this.controls.setTimeout('],
  ],
  'ReplyStrategies/RandomizedStickerReplyStrategy': [
    ['constructor(private readonly telegram: TelegramService) {}', 'constructor(private readonly telegram: TelegramService, private readonly controls: Controls) {}'],
    ['Math.random()', 'this.controls.random()'],
  ],
};

for (const [name, substitutions] of Object.entries(changes)) {
  const source = resolve('src', name + '.ts');
  let content = await Bun.file(source).text();
  for (const [original, injected] of substitutions) {
    if (!content.includes(original)) throw new Error('Missing source pattern ' + name + ': ' + original);
    content = content.replaceAll(original, injected);
  }
  content = content.replaceAll(/from '([.][^']+)';/g, (_, target: string) => {
    if (target === './controls.ts') return "from '../controls.ts';";
    const relative = resolve(dirname(source), target).replace(/\.js$/, '');
    const injectedNames = Object.keys(changes).filter(n => n !== 'TelegramService');
    const injected = injectedNames.find(n => relative === resolve('src', n));
    return injected ? `from '${resolve('.prototype-200/injected', injected + '.ts')}';` : `from '${relative}.ts';`;
  });
  if (name !== 'TelegramService') content = "import type { Controls } from '" + resolve('.prototype-200/controls.ts') + "';\n" + content;
  const output = resolve('.prototype-200/injected', name + '.ts');
  await mkdir(dirname(output), {recursive:true});
  await Bun.write(output, content);
}
