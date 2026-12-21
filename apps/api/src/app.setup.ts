import type { INestApplication } from '@nestjs/common';
import type { Express } from 'express';
import cookieParser from 'cookie-parser';
import { requestContext } from './common/request-context.js';

export function configureApp(app: INestApplication) {
  // Behind the Next.js proxy (or a load balancer), read the real client IP from
  // X-Forwarded-For for rate limiting and audit logs. Only trust listed proxies.
  if (process.env.TRUST_PROXY) {
    (app.getHttpAdapter().getInstance() as Express).set(
      'trust proxy',
      process.env.TRUST_PROXY,
    );
  }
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
