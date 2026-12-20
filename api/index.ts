import type { IncomingMessage, ServerResponse } from 'http';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';

let appPromise: Promise<NestFastifyApplication> | null = null;

async function getApp(): Promise<NestFastifyApplication> {
  if (!appPromise) {
    appPromise = (async () => {
      // Importa o bundle compilado pelo nest build (preserva emitDecoratorMetadata)
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { createNestApp } = require('../dist/src/bootstrap') as {
        createNestApp: () => Promise<NestFastifyApplication>;
      };
      const app = await createNestApp();
      await app.init();
      await app.getHttpAdapter().getInstance().ready();
      return app;
    })();
  }
  return appPromise;
}

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const app = await getApp();
  const fastify = app.getHttpAdapter().getInstance();
  fastify.server.emit('request', req, res);
}
