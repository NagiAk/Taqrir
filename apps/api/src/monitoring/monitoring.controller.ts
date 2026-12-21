import { Body, Controller, HttpCode, Post, Req } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import { z } from 'zod';
import { Public } from '../common/decorators.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { MonitoringService } from './monitoring.service.js';
import { scrubPath } from './scrub.js';

const clientErrorSchema = z
  .object({
    name: z.string().max(120).optional(),
    message: z.string().max(2000),
    stack: z.string().max(20_000).optional(),
    path: z.string().max(2000),
  })
  .strict();

@Controller('monitoring')
export class MonitoringController {
  constructor(private readonly monitoring: MonitoringService) {}

  @Public()
  @Post('client-errors')
  @HttpCode(204)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  async clientError(
    @Body(new ZodPipe(clientErrorSchema))
    body: z.infer<typeof clientErrorSchema>,
    @Req() req: Request,
  ) {
    const org = req.headers['x-organization-id'];
    await this.monitoring.record({
      source: 'web',
      name: body.name ?? 'Error',
      message: body.message,
      stack: body.stack,
      route: scrubPath(body.path),
      organizationId: typeof org === 'string' ? org.slice(0, 36) : null,
    });
  }
}
