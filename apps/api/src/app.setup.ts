import type { INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import { requestContext } from './common/request-context.js';

export function configureApp(app: INestApplication) {
  // Behind the Next.js proxy (or a load balancer), read the real client IP from
  // X-Forwarded-For for rate limiting and audit logs. Only trust listed proxies.
  const express = app as NestExpressApplication;
  if (process.env.TRUST_PROXY)
    express.set('trust proxy', process.env.TRUST_PROXY);
  express.disable('x-powered-by');
  // The default 100 kB refused long reports, big templates and drawn signatures.
  express.useBodyParser('json', { limit: '2mb' });
  app.setGlobalPrefix('api');
  app.use(cookieParser());
  app.use((_req: unknown, _res: unknown, next: () => void) =>
    requestContext.run({}, next),
  );
  app.enableCors({
    origin: process.env.WEB_ORIGIN ?? 'http://localhost:3000',
    credentials: true,
  });
}
