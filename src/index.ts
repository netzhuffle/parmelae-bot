import * as Sentry from '@sentry/node';

import { runDeployCommand } from './Deploy/DeployCommand.js';

void (async () => {
  if (Bun.argv[2] === 'deploy') {
    const exitCode = await runDeployCommand(Bun.argv.slice(3));
    process.exit(exitCode);
  }

  const { botModule, configModule, containerModule } = await Promise.allKeyed({
    botModule: import('./Bot.js'),
    configModule: import('./Config.js'),
    containerModule: import('./inversify.config.js'),
  });
  const container = containerModule.default;
  const config = container.get(configModule.Config);
  if (config.sentryDsn) {
    Sentry.init({
      dsn: config.sentryDsn,
      tracesSampleRate: 0.1,
      integrations: [
        Sentry.rewriteFramesIntegration({
          root: process.cwd(),
        }),
      ],
    });
  }

  const bot = await container.getAsync(botModule.Bot);
  if (Bun.argv[2] === '--check-startup') {
    const { PrismaClient } = await import('./generated/prisma/client.js');
    const prisma = container.get(PrismaClient);
    try {
      const { ScheduledMessageRepository } =
        await import('./Repositories/ScheduledMessageRepository.js');
      await container.get(ScheduledMessageRepository).retrieveAll();
    } finally {
      await prisma.$disconnect();
    }
    console.log('Startup check passed.');
    return;
  }

  bot.start();
})();
