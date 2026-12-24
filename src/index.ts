import * as Sentry from '@sentry/node';

import { runDeployCommand } from './Deploy/DeployCommand.js';

void (async () => {
  if (Bun.argv[2] === 'deploy') {
    const exitCode = await runDeployCommand(Bun.argv.slice(3));
    process.exit(exitCode);
  }

  const { createApplication } = await import('./Application.js');
  const { Config } = await import('./Config.js');
  const config = new Config();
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

  const app = await createApplication({ config });
  if (Bun.argv[2] === '--check-startup') {
    try {
      await app.checkStartup();
    } finally {
      await app.close();
    }
    console.log('Startup check passed.');
    return;
  }

  await app.start({ ingress: 'poll' });
})();
