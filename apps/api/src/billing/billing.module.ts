import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { AiUsageController } from './ai-usage.controller.js';
import { AdminAccountsService } from './admin-accounts.service.js';
import {
  AdminErrorsController,
  AdminOrganizationsController,
  AdminStatsController,
  BillingController,
  ImpersonationController,
} from './billing.controller.js';
import { BillingService } from './billing.service.js';
import { ImpersonationService } from './impersonation.service.js';
import { PlatformAdminGuard } from './platform-admin.guard.js';
import { StatsService } from './stats.service.js';

@Module({
  imports: [AuthModule],
  controllers: [
    BillingController,
    AdminErrorsController,
    AdminOrganizationsController,
    AdminStatsController,
    ImpersonationController,
    AiUsageController,
  ],
  providers: [
    BillingService,
    AdminAccountsService,
    ImpersonationService,
    PlatformAdminGuard,
    StatsService,
  ],
})
export class BillingModule {}
