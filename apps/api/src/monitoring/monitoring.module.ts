import { Global, Module } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { MailModule } from '../mail/mail.module.js';
import { ErrorFilter } from './error.filter.js';
import { MonitoringController } from './monitoring.controller.js';
import { MonitoringService } from './monitoring.service.js';

@Global()
@Module({
  imports: [MailModule],
  controllers: [MonitoringController],
  providers: [
    MonitoringService,
    { provide: APP_FILTER, useClass: ErrorFilter },
  ],
  exports: [MonitoringService],
})
export class MonitoringModule {}
