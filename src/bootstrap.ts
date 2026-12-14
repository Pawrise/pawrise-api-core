import { INestApplication, RequestMethod } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { ServerResponse } from 'node:http';
import { createValidationPipe } from './common/validation';
import { ENV, type Env } from './config/env';
import { PhotoStorage, PHOTO_ROUTE } from './infra/photo-storage';

/** Réglages communs au serveur et aux tests de bout en bout. */
export function configureApp(app: NestExpressApplication): INestApplication {
  const env = app.get<Env>(ENV);
  app.disable('x-powered-by');
  app.set('trust proxy', env.TRUST_PROXY_HOPS);
  app.useBodyParser('json', { limit: '16kb' });
  // Convention 7 : version dans l'URL. Restent à la racine : la sonde et les routes internes du chatbot.
  app.setGlobalPrefix('v1', {
    exclude: [
      { path: 'health', method: RequestMethod.GET },
      { path: 'internal/pets/:ref/profile', method: RequestMethod.GET },
      { path: 'internal/pets/:ref/telemetry', method: RequestMethod.GET },
      { path: 'internal/pets/:ref/alerts', method: RequestMethod.GET },
      { path: 'internal/owners/:userId', method: RequestMethod.DELETE },
    ],
  });
  // Photos des chiens, servies telles quelles (noms aléatoires, fichiers immuables : nouvelle photo = nouveau nom).
  app.useStaticAssets(app.get(PhotoStorage).dir, {
    prefix: `${PHOTO_ROUTE}/`,
    index: false,
    dotfiles: 'deny',
    immutable: true,
    maxAge: '365d',
    setHeaders: (res: ServerResponse) => res.setHeader('X-Content-Type-Options', 'nosniff'),
  });
  app.useGlobalPipes(createValidationPipe());
  app.enableShutdownHooks();
  return app;
}
