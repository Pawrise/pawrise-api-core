import './load-env';
import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { configureApp } from './bootstrap';
import { ENV, loadEnv, type Env } from './config/env';

async function main(): Promise<void> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule.forRoot(loadEnv()), {
    bodyParser: false,
  });
  configureApp(app);
  const env = app.get<Env>(ENV);
  await app.listen(env.PORT, '0.0.0.0');
  const logger = new Logger('pawrise-api-core');
  logger.log(`Prêt sur http://localhost:${env.PORT} (${env.NODE_ENV}), JWKS : ${env.JWKS_URL}`);
  if (env.DEV_ROUTES) logger.warn('Routes de dev actives (/v1/dev/...)');
  if (!env.INTERNAL_TOKEN) logger.warn('Routes /internal sans jeton (INTERNAL_TOKEN vide)');
}

void main();
