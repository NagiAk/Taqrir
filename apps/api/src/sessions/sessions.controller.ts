import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { AuditService } from '../audit/audit.service.js';
import { CurrentOrg, CurrentUser, Roles } from '../common/decorators.js';
import { clientInfo, type AuthUser, type OrgContext } from '../common/types.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { OrgGuard } from '../organizations/org.guard.js';
import {
  createSessionSchema,
  listSessionsQuery,
  progressQuery,
  saveAnswersSchema,
  updateSessionSchema,
  type CreateSessionInput,
  type ListSessionsQuery,
  type SaveAnswersInput,
  type UpdateSessionInput,
} from './sessions.schemas.js';
import { SessionsService } from './sessions.service.js';

/**
 * Sessions hold clinical content: only clinicians and managers can use them, not
 * assistants. Every access is audited; answer values are never written to the log.
 */
@Controller('sessions')
@UseGuards(OrgGuard)
@Roles('owner', 'admin', 'practitioner')
export class SessionsController {
  constructor(
    private readonly sessions: SessionsService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  list(
    @CurrentOrg() org: OrgContext,
    @Query(new ZodPipe(listSessionsQuery)) query: ListSessionsQuery,
  ) {
    return this.sessions.list(org, query);
  }

  @Get('progress')
  async progress(
    @CurrentOrg() org: OrgContext,
    @CurrentUser() user: AuthUser,
    @Query(new ZodPipe(progressQuery)) query: { patientId: string },
    @Req() req: Request,
  ) {
    const measures = await this.sessions.progress(org, query.patientId);
    await this.audit.log({
      action: 'patient.progress_view',
      entityType: 'patient',
      entityId: query.patientId,
      organizationId: org.organizationId,
      userId: user.id,
      client: clientInfo(req),
    });
    return measures;
  }

  @Post()
  async create(
    @CurrentOrg() org: OrgContext,
    @CurrentUser() user: AuthUser,
    @Body(new ZodPipe(createSessionSchema)) body: CreateSessionInput,
    @Req() req: Request,
  ) {
    const session = await this.sessions.create(org, user.id, body);
    await this.log('session.create', session.id, org, user, req, {
      patientId: body.patientId,
      templateId: body.templateId,
    });
    return session;
  }

  @Get(':id')
  async get(
    @CurrentOrg() org: OrgContext,
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: Request,
  ) {
    const session = await this.sessions.get(org, id);
    await this.log('session.view', id, org, user, req, {
      patientId: session.patient.id,
    });
    return session;
  }

  @Patch(':id')
  async update(
    @CurrentOrg() org: OrgContext,
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(updateSessionSchema)) body: UpdateSessionInput,
    @Req() req: Request,
  ) {
    const session = await this.sessions.update(org, id, body);
    await this.log('session.update', id, org, user, req, {
      fields: Object.keys(body),
      status: body.status,
    });
    return session;
  }

  @Put(':id/answers')
  async saveAnswers(
    @CurrentOrg() org: OrgContext,
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(saveAnswersSchema)) body: SaveAnswersInput,
    @Req() req: Request,
  ) {
    const result = await this.sessions.saveAnswers(org, user.id, id, body);
    await this.log('session.answers_save', id, org, user, req, {
      fields: Object.keys(body.answers),
    });
    return result;
  }

  private log(
    action: string,
    id: string,
    org: OrgContext,
    user: AuthUser,
    req: Request,
    metadata?: Record<string, unknown>,
  ) {
    return this.audit.log({
      action,
      entityType: 'session',
      entityId: id,
      organizationId: org.organizationId,
      userId: user.id,
      client: clientInfo(req),
      metadata,
    });
  }
}
