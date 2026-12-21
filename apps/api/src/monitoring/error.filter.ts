import {
  ArgumentsHost,
  Catch,
  HttpException,
  Inject,
  Logger,
} from '@nestjs/common';
import { BaseExceptionFilter } from '@nestjs/core';
import type { AppRequest } from '../common/types.js';
import { MonitoringService } from './monitoring.service.js';
import { scrubMessage, scrubStack } from './scrub.js';

/**
 * Every server error (5xx or unexpected exception) is recorded, then answered as before. An
 * unexpected exception is logged scrubbed: Nest's default handler would print its raw message,
 * which can hold a name or an e-mail, to the server logs.
 */
@Catch()
export class ErrorFilter extends BaseExceptionFilter {
  @Inject(MonitoringService) private readonly monitoring!: MonitoringService;
  private readonly log = new Logger('ExceptionsHandler');

  catch(exception: unknown, host: ArgumentsHost) {
    if (host.getType() === 'http') {
      const status =
        exception instanceof HttpException ? exception.getStatus() : 500;
      if (status >= 500) {
        const req = host.switchToHttp().getRequest<AppRequest>();
        const err =
          exception instanceof Error ? exception : new Error(String(exception));
        const org = req.headers['x-organization-id'];
        void this.monitoring.record({
          source: 'api',
          name: err.name,
          message: err.message,
          stack: err.stack,
          // The route pattern (/api/patients/:id), never the ids or the query.
          route:
            (req.route as { path?: string } | undefined)?.path ??
            req.path?.split('?')[0],
          method: req.method,
          status,
          userId: req.user?.id ?? null,
          organizationId: typeof org === 'string' ? org.slice(0, 36) : null,
        });
      }
    }
    if (host.getType() === 'http' && !(exception instanceof HttpException)) {
      const err =
        exception instanceof Error ? exception : new Error(String(exception));
      this.log.error(
        `${err.name}: ${scrubMessage(err.message)}`,
        scrubStack(err.stack) ?? undefined,
      );
      const res = host.switchToHttp().getResponse<{
        headersSent: boolean;
        status: (n: number) => { json: (b: unknown) => void };
      }>();
      if (!res.headersSent)
        res
          .status(500)
          .json({ statusCode: 500, message: 'Internal server error' });
      return;
    }
    super.catch(exception, host);
  }
}
