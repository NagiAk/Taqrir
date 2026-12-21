import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { AuditService } from '../audit/audit.service.js';
import { CurrentOrg, CurrentUser, Roles } from '../common/decorators.js';
import { clientInfo, type AuthUser, type OrgContext } from '../common/types.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { OrgGuard } from '../organizations/org.guard.js';
import {
  assistSchema,
  createReportSchema,
  postMessageSchema,
  saveReportSchema,
  type AssistBody,
  type CreateReportInput,
  type PostMessageInput,
  type SaveReportInput,
} from './reports.schemas.js';
import { ReportsService } from './reports.service.js';

@Controller('sessions/:sessionId/report')
@UseGuards(OrgGuard)
@Roles('owner', 'admin', 'practitioner')
export class ReportsController {
  constructor(
    private readonly reports: ReportsService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  async get(
    @CurrentOrg() org: OrgContext,
    @CurrentUser() user: AuthUser,
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
    @Req() req: Request,
  ) {
    const report = await this.reports.get(org, sessionId);
    await this.log('report.view', report.id, org, user, req, { sessionId });
    return report;
  }

  // AI drafts cost money: a tighter limit than the global one.
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post()
  async create(
    @CurrentOrg() org: OrgContext,
    @CurrentUser() user: AuthUser,
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
    @Body(new ZodPipe(createReportSchema)) body: CreateReportInput,
    @Req() req: Request,
  ) {
    const report = await this.reports.create(org, user.id, sessionId, body);
    await this.log(
      body.source === 'ai' ? 'report.ai_draft' : 'report.create',
      report.id,
      org,
      user,
      req,
      {
        sessionId,
        replace: body.replace,
        version: report.version,
      },
    );
    return report;
  }

  @Put()
  async save(
    @CurrentOrg() org: OrgContext,
    @CurrentUser() user: AuthUser,
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
    @Body(new ZodPipe(saveReportSchema)) body: SaveReportInput,
    @Req() req: Request,
  ) {
    const result = await this.reports.save(org, sessionId, body);
    await this.log('report.save', sessionId, org, user, req, {
      sections: body.sections.map((s) => s.key),
    });
    return result;
  }

  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post('steps/:stepKey/text')
  @HttpCode(200)
  async stepText(
    @CurrentOrg() org: OrgContext,
    @CurrentUser() user: AuthUser,
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
    @Param('stepKey') stepKey: string,
    @Req() req: Request,
  ) {
    const result = await this.reports.stepText(
      org,
      user.id,
      sessionId,
      stepKey,
    );
    await this.log('report.step_text', sessionId, org, user, req, {
      sessionId,
      stepKey,
      source: result.source,
    });
    return result;
  }

  /**
   * The report assistant (rewrite for the family, polish, conclusion, recommendations, letters).
   * Streams newline-delimited JSON: {"text"} pieces, then {"done", "source"} or {"error", "code"}.
   */
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post('assist')
  async assist(
    @CurrentOrg() org: OrgContext,
    @CurrentUser() user: AuthUser,
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
    @Body(new ZodPipe(assistSchema)) body: AssistBody,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    // Checks throw before anything is written, so they reach the client as normal HTTP errors.
    const { run } = await this.reports.prepareAssist(
      org,
      user.id,
      sessionId,
      body,
    );
    await this.log('report.assist', sessionId, org, user, req, {
      sessionId,
      action: body.action,
    });

    res.status(200);
    res.setHeader('content-type', 'application/x-ndjson; charset=utf-8');
    res.setHeader('cache-control', 'no-cache, no-transform');
    res.setHeader('x-accel-buffering', 'no');
    res.flushHeaders();
    const abort = new AbortController();
    res.on('close', () => abort.abort());
    try {
      await run((event) => {
        if (!res.writableEnded) res.write(`${JSON.stringify(event)}\n`);
      }, abort.signal);
    } catch {
      if (!res.writableEnded)
        res.write(
          `${JSON.stringify({ error: 'Une erreur est survenue.', code: 'internal' })}\n`,
        );
    }
    res.end();
  }

  @Post('finalize')
  @HttpCode(200)
  async finalize(
    @CurrentOrg() org: OrgContext,
    @CurrentUser() user: AuthUser,
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
    @Req() req: Request,
  ) {
    const report = await this.reports.finalize(org, user.id, sessionId);
    await this.log('report.finalize', report.id, org, user, req, { sessionId });
    return report;
  }

  @Post('reopen')
  @HttpCode(200)
  async reopen(
    @CurrentOrg() org: OrgContext,
    @CurrentUser() user: AuthUser,
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
    @Req() req: Request,
  ) {
    const report = await this.reports.reopen(org, sessionId);
    await this.log('report.reopen', report.id, org, user, req, { sessionId });
    return report;
  }

  @Get('messages')
  messages(
    @CurrentOrg() org: OrgContext,
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
  ) {
    return this.reports.messages(org, sessionId);
  }

  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Post('messages')
  postMessage(
    @CurrentOrg() org: OrgContext,
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
    @Body(new ZodPipe(postMessageSchema)) body: PostMessageInput,
  ) {
    return this.reports.postMessage(org, sessionId, body.body);
  }

  private log(
    action: string,
    id: string,
    org: OrgContext,
    user: AuthUser,
    req: Request,
    metadata: Record<string, unknown>,
  ) {
    return this.audit.log({
      action,
      entityType: 'report',
      entityId: id,
      organizationId: org.organizationId,
      userId: user.id,
      client: clientInfo(req),
      metadata,
    });
  }
}
