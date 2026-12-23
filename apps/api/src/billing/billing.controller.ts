import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { AuditService } from '../audit/audit.service.js';
import { CurrentUser } from '../common/decorators.js';
import { clientInfo, type AuthUser } from '../common/types.js';
import { ZodPipe } from '../common/zod.pipe.js';
import {
  activateSchema,
  createAccountSchema,
  listOrganizationsQuery,
  type CreateAccountInput,
  extendTrialSchema,
  impersonateSchema,
  listAccountsQuery,
  suspendSchema,
  type ActivateInput,
  type ListAccountsQuery,
} from './billing.schemas.js';
import { AdminAccountsService } from './admin-accounts.service.js';
import { ImpersonationService } from './impersonation.service.js';
import { StatsService } from './stats.service.js';
import { BillingService } from './billing.service.js';
import { MonitoringService } from '../monitoring/monitoring.service.js';
import { PlatformAdminGuard } from './platform-admin.guard.js';

@Controller('admin/accounts')
@UseGuards(PlatformAdminGuard)
export class BillingController {
  constructor(
    private readonly billing: BillingService,
    private readonly accounts: AdminAccountsService,
    private readonly impersonation: ImpersonationService,
    private readonly audit: AuditService,
  ) {}

  @Post(':id/impersonate')
  @HttpCode(200)
  async impersonate(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(impersonateSchema)) body: { reason: string },
    @CurrentUser() admin: AuthUser,
    @Req() req: Request,
  ) {
    const res = await this.impersonation.start(
      admin.id,
      id,
      body.reason,
      clientInfo(req),
    );
    await this.log('admin.impersonate', id, admin, req, {
      impersonationId: res.id,
      reason: body.reason,
      emailSent: res.emailSent,
    });
    return res;
  }

  @Get(':id/impersonations')
  impersonations(@Param('id', ParseUUIDPipe) id: string) {
    return this.impersonation.history(id);
  }

  @Post()
  async create(
    @Body(new ZodPipe(createAccountSchema)) body: CreateAccountInput,
    @CurrentUser() admin: AuthUser,
    @Req() req: Request,
  ) {
    const res = await this.accounts.create(body);
    await this.audit.log({
      action: res.existingAccount ? 'admin.member_add' : 'admin.account_create',
      entityType: 'user',
      entityId: res.userId,
      userId: admin.id,
      organizationId: res.organizationId,
      client: clientInfo(req),
      metadata: {
        mode: body.mode,
        role: res.role,
        ...(body.mode === 'organization'
          ? { kind: body.organization.kind }
          : { categories: body.categories }),
      },
    });
    return res;
  }

  @Post(':id/welcome-link')
  @HttpCode(200)
  async welcome(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() admin: AuthUser,
    @Req() req: Request,
  ) {
    const res = await this.accounts.resendWelcome(id);
    await this.log('admin.welcome_link', id, admin, req, {
      emailSent: res.emailSent,
    });
    return res;
  }

  @Get()
  list(@Query(new ZodPipe(listAccountsQuery)) query: ListAccountsQuery) {
    return this.billing.listAccounts(query);
  }

  @Get(':id/history')
  history(@Param('id', ParseUUIDPipe) id: string) {
    return this.billing.history(id);
  }

  @Post(':id/activate')
  @HttpCode(200)
  async activate(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(activateSchema)) body: ActivateInput,
    @CurrentUser() admin: AuthUser,
    @Req() req: Request,
  ) {
    const res = await this.billing.activate(id, body, admin.id);
    await this.log('billing.activate', id, admin, req, {
      ...body,
      paidUntil: res.paidUntil,
    });
    return res;
  }

  @Post(':id/periods/:periodId/cancel')
  @HttpCode(200)
  async cancelPeriod(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('periodId', ParseUUIDPipe) periodId: string,
    @CurrentUser() admin: AuthUser,
    @Req() req: Request,
  ) {
    const res = await this.billing.cancelPeriod(id, periodId);
    await this.log('billing.cancel_period', id, admin, req, {
      periodId,
      paidUntil: res.paidUntil,
    });
    return res;
  }

  @Post(':id/trial')
  @HttpCode(200)
  async extendTrial(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(extendTrialSchema)) body: { days: number },
    @CurrentUser() admin: AuthUser,
    @Req() req: Request,
  ) {
    const res = await this.billing.extendTrial(id, body.days);
    await this.log('billing.trial_extend', id, admin, req, {
      days: body.days,
      trialEndsAt: res.trialEndsAt,
    });
    return res;
  }

  @Post(':id/suspend')
  @HttpCode(200)
  async suspend(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(suspendSchema)) body: { suspended: boolean },
    @CurrentUser() admin: AuthUser,
    @Req() req: Request,
  ) {
    const res = await this.billing.setSuspended(id, body.suspended, admin.id);
    await this.log(
      body.suspended ? 'billing.suspend' : 'billing.unsuspend',
      id,
      admin,
      req,
    );
    return res;
  }

  private log(
    action: string,
    userId: string,
    admin: AuthUser,
    req: Request,
    metadata?: Record<string, unknown>,
  ) {
    return this.audit.log({
      action,
      entityType: 'user',
      entityId: userId,
      userId: admin.id,
      client: clientInfo(req),
      metadata,
    });
  }
}

@Controller('admin/organizations')
@UseGuards(PlatformAdminGuard)
export class AdminOrganizationsController {
  constructor(private readonly accounts: AdminAccountsService) {}

  @Get()
  list(@Query(new ZodPipe(listOrganizationsQuery)) q: { search?: string }) {
    return this.accounts.listOrganizations(q.search);
  }

  @Get(':id')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.accounts.organizationDetail(id);
  }
}

@Controller('auth/impersonation')
export class ImpersonationController {
  constructor(
    private readonly impersonation: ImpersonationService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  current(@CurrentUser() user: AuthUser) {
    return user.impersonation
      ? this.impersonation.current(user.impersonation.id)
      : null;
  }

  @Post('end')
  @HttpCode(204)
  async end(@CurrentUser() user: AuthUser, @Req() req: Request) {
    if (!user.impersonation) return;
    await this.impersonation.end(user.impersonation.id);
    await this.audit.log({
      action: 'admin.impersonate_end',
      entityType: 'user',
      entityId: user.id,
      userId: user.impersonation.adminId,
      client: clientInfo(req),
      metadata: { impersonationId: user.impersonation.id },
    });
  }
}

@Controller('admin/errors')
@UseGuards(PlatformAdminGuard)
export class AdminErrorsController {
  constructor(private readonly monitoring: MonitoringService) {}

  @Get()
  list(@Query('status') status?: string) {
    return this.monitoring.list(status === 'resolved' ? 'resolved' : 'open');
  }

  @Post(':id/resolve')
  @HttpCode(204)
  async resolve(@Param('id', ParseUUIDPipe) id: string) {
    await this.monitoring.resolve(id);
  }
}

@Controller('admin/stats')
@UseGuards(PlatformAdminGuard)
export class AdminStatsController {
  constructor(private readonly stats: StatsService) {}

  @Get()
  overview() {
    return this.stats.overview();
  }
}
