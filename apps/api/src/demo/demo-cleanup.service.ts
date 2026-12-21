import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../config.js';
import { DemoService } from './demo.service.js';

/** Erases expired demo clinics every 30 minutes (not in tests: they call `sweep` themselves). */
@Injectable()
export class DemoCleanupService
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(DemoCleanupService.name);
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly demo: DemoService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  onApplicationBootstrap() {
    if (this.config.get('NODE_ENV', { infer: true }) === 'test') return;
    const tick = () =>
      void this.demo
        .sweep()
        .then((n) => n && this.logger.log(`${n} expired demo clinic(s) erased`))
        .catch((err: Error) =>
          this.logger.error(`Demo sweep failed: ${err.message}`),
        );
    this.timer = setTimeout(() => {
      tick();
      this.timer = setInterval(tick, 30 * 60_000);
      this.timer.unref();
    }, 60_000);
    this.timer.unref();
  }

  onApplicationShutdown() {
    clearTimeout(this.timer);
    clearInterval(this.timer);
  }
}
