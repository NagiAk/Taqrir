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
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import { AuditService } from '../audit/audit.service.js';
import {
  CurrentOrg,
  CurrentUser,
  Public,
  Roles,
} from '../common/decorators.js';
import { clientInfo, type AuthUser, type OrgContext } from '../common/types.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { OrgGuard } from '../organizations/org.guard.js';
import {
  createShareSchema,
  listSharesQuery,
  openShareSchema,
  signShareSchema,
  type CreateShareInput,
  type SignShareInput,
} from './shares.schemas.js';
import {
  logExerciseSchema,
  type LogExerciseInput,
} from '../therapy/therapy.schemas.js';
import { SharesService } from './shares.service.js';

@Controller('shares')
@UseGuards(OrgGuard)
@Roles('owner', 'admin', 'practitioner')
export class SharesController {
  constructor(
    private readonly shares: SharesService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  list(
    @CurrentOrg() org: OrgContext,
    @Query(new ZodPipe(listSharesQuery)) q: { patientId: string },
  ) {
    return this.shares.list(org, q.patientId);
  }

  @Post()
  async create(
    @CurrentOrg() org: OrgContext,
    @CurrentUser() user: AuthUser,
    @Body(new ZodPipe(createShareSchema)) body: CreateShareInput,
    @Req() req: Request,
  ) {
    const result = await this.shares.create(org, user.id, body);
    await this.audit.log({
      action: 'share.create',
      entityType: 'share',
      entityId: result.share.id,
      organizationId: org.organizationId,
      userId: user.id,
      client: clientInfo(req),
      metadata: {
        patientId: body.patientId,
        kind: body.kind,
        days: body.days,
        sms: result.sms,
      },
    });
    return result;
  }

  @Post(':id/revoke')
  @HttpCode(200)
  async revoke(
    @CurrentOrg() org: OrgContext,
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: Request,
  ) {
    const share = await this.shares.revoke(org, id);
    await this.audit.log({
      action: 'share.revoke',
      entityType: 'share',
      entityId: id,
      organizationId: org.organizationId,
      userId: user.id,
      client: clientInfo(req),
      metadata: { patientId: share.patientId },
    });
    return share;
  }
}

/**
 * The family's side, without an account: the token in the link, then the patient's birth date.
 * Tight rate limits on top of the lock after 5 wrong dates.
 */
@Controller('public/shares')
@Public()
@Throttle({ default: { limit: 20, ttl: 60_000 } })
export class PublicSharesController {
  constructor(
    private readonly shares: SharesService,
    private readonly audit: AuditService,
  ) {}

  @Get(':token')
  peek(@Param('token') token: string) {
    return this.shares.peek(token);
  }

  @Post(':token/open')
  @HttpCode(200)
  async open(
    @Param('token') token: string,
    @Body(new ZodPipe(openShareSchema)) body: { birthDate: string },
    @Req() req: Request,
  ) {
    const { share, content } = await this.shares.open(token, body.birthDate);
    await this.audit.log({
      action: 'share.open',
      entityType: 'share',
      entityId: share.id,
      organizationId: share.organizationId,
      client: clientInfo(req),
      metadata: { patientId: share.patientId, kind: share.kind },
    });
    return content;
  }

  @Post(':token/exercise-log')
  @HttpCode(200)
  async logExercise(
    @Param('token') token: string,
    @Body(new ZodPipe(logExerciseSchema)) body: LogExerciseInput,
    @Req() req: Request,
  ) {
    const { share, plan } = await this.shares.logExercise(token, body);
    await this.audit.log({
      action: 'share.exercise_log',
      entityType: 'share',
      entityId: share.id,
      organizationId: share.organizationId,
      client: clientInfo(req),
      metadata: {
        patientId: share.patientId,
        exerciseId: body.exerciseId,
        date: body.date,
        done: body.done,
      },
    });
    return plan;
  }

  @Post(':token/sign')
  @HttpCode(200)
  async sign(
    @Param('token') token: string,
    @Body(new ZodPipe(signShareSchema)) body: SignShareInput,
    @Req() req: Request,
  ) {
    const { share, granted } = await this.shares.sign(token, body);
    await this.audit.log({
      action: 'share.sign',
      entityType: 'share',
      entityId: share.id,
      organizationId: share.organizationId,
      client: clientInfo(req),
      metadata: { patientId: share.patientId, granted },
    });
    return { signed: true, granted };
  }
}
