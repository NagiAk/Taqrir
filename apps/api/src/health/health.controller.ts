import {
  Controller,
  Get,
  Inject,
  Res,
  ServiceUnavailableException,
} from '@nestjs/common';
import { sql } from 'drizzle-orm';
import type { Response } from 'express';
import { Public } from '../common/decorators.js';
import { DB, type Db } from '../db/db.module.js';
import { MonitoringService } from '../monitoring/monitoring.service.js';
import { AudioStorageService } from '../recordings/audio-storage.service.js';

/**
 * For an uptime monitor (UptimeRobot, Better Stack…) polling every minute: 200 when the database
 * and the audio storage answer, 503 otherwise. Public, so it says nothing about users or data.
 */
@Controller('health')
export class HealthController {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly audio: AudioStorageService,
    private readonly monitoring: MonitoringService,
  ) {}

  @Public()
  @Get()
  async check(@Res({ passthrough: true }) res: Response) {
    res.setHeader('Cache-Control', 'no-store');
    const started = Date.now();
    const database = await this.db
      .execute(sql`SELECT 1`)
      .then(() => ({ ok: true, ms: Date.now() - started }))
      .catch(() => ({ ok: false, ms: Date.now() - started }));
    const storage = await this.audio
      .writable()
      .then((ok) => ({ ok }))
      .catch(() => ({ ok: false }));
    const body = {
      status: database.ok && storage.ok ? 'ok' : 'down',
      database,
      storage,
      uptimeSeconds: Math.round(
        (Date.now() - this.monitoring.startedAt.getTime()) / 1000,
      ),
      version: process.env.APP_VERSION ?? 'dev',
    };
    if (body.status !== 'ok') throw new ServiceUnavailableException(body);
    return body;
  }
}
