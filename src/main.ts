import { ConfigService } from '@nestjs/config';
import { Logger } from 'nestjs-pino';
import { createNestApp } from './bootstrap';
import { EnvConfig } from './config/env.schema';
import { YjsCollabService } from './modules/realtime/yjs-collab.service';

async function bootstrap(): Promise<void> {
  const app = await createNestApp();
  const config = app.get<ConfigService<EnvConfig, true>>(ConfigService);
  const port = config.get('PORT', { infer: true });
  const apiPrefix = config.get('API_PREFIX', { infer: true });

  const yjsCollab = app.get(YjsCollabService);
  yjsCollab.attachToServer(app.getHttpServer());

  await app.listen(port, '0.0.0.0');
  const logger = app.get(Logger);
  logger.log(`API Codice das Estrelas Cadentes rodando em http://localhost:${port}/${apiPrefix}`);
  logger.log(`Swagger disponivel em http://localhost:${port}/${apiPrefix}/docs`);
}

void bootstrap();
