import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { Throttle } from '@nestjs/throttler';
import { z } from 'zod';
import { AuditService } from '../audit/audit.service.js';
import {
  CurrentOrg,
  CurrentUser,
  Roles,
  NoImpersonation,
} from '../common/decorators.js';
import { clientInfo, type AuthUser, type OrgContext } from '../common/types.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { OrgGuard } from '../organizations/org.guard.js';
import { ClinicExportService } from './clinic-export.service.js';
import { PrivacyService } from './privacy.service.js';

const clinicExportSchema = z
  .object({
    password: z.string().min(1).max(200),
    includeAudio: z.boolean().default(false),
  })
  .strict();

const eraseSchema = z
  .object({ confirmLastName: z.string().trim().min(1).max(200) })
  .strict();

@Controller('privacy')
@UseGuards(OrgGuard)
export class PrivacyController {
  constructor(
    private readonly privacy: PrivacyService,
    private readonly clinicExport: ClinicExportService,
    private readonly audit: AuditService,
  ) {}

  @NoImpersonation()
  @Post('clinic-export')
  @Roles('owner')
  @Throttle({ default: { limit: 5, ttl: 3_600_000 } })
  async exportClinic(
    @CurrentOrg() org: OrgContext,
    @Body(new ZodPipe(clinicExportSchema))
    body: z.infer<typeof clinicExportSchema>,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const client = clientInfo(req);
    const clinic = await this.clinicExport.authorize(
      org,
      body.password,
      client,
    );
    const name = clinic
      .normalize('NFD')
      .replace(/[^\w -]/g, '')
      .trim()
      .replace(/\s+/g, '-')
      .slice(0, 40);
    res.status(200);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="taqrir-${name || 'cabinet'}-${new Date().toISOString().slice(0, 10)}.zip"`,
    );
    res.setHeader('Cache-Control', 'no-store');
    const sink = (chunk: Buffer) =>
      new Promise<void>((resolve, reject) => {
        if (res.destroyed) return reject(new Error('client gone'));
        if (res.write(chunk)) resolve();
        else {
          // A download given up while waiting never drains.
          const next = () => {
            res.off('drain', next).off('close', next);
            if (res.destroyed) reject(new Error('client gone'));
            else resolve();
          };
          res.on('drain', next).on('close', next);
        }
      });
    try {
      await this.clinicExport.write(
        org,
        { includeAudio: body.includeAudio },
        sink,
        client,
      );
      res.end();
    } catch (err) {
      // Headers are sent: the only honest signal left is a broken download.
      res.destroy(err as Error);
    }
  }

  @Get('patients/:id/export')
  @Roles('owner', 'admin', 'practitioner')
  async export(
    @CurrentOrg() org: OrgContext,
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const data = await this.privacy.exportPatient(org, id);
    await this.log('patient.export', id, org, user, req);
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="dossier-${new Date().toISOString().slice(0, 10)}.json"`,
    );
    res.setHeader('Cache-Control', 'no-store');
    return data;
  }

  @Get('patients/:id/access-log')
  @Roles('owner', 'admin', 'practitioner')
  async accessLog(
    @CurrentOrg() org: OrgContext,
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: Request,
  ) {
    const entries = await this.privacy.accessLog(org, id);
    await this.log('patient.access_log_view', id, org, user, req);
    return entries;
  }

  @NoImpersonation()
  @Post('patients/:id/erase')
  @HttpCode(200)
  @Roles('owner', 'admin')
  async erase(
    @CurrentOrg() org: OrgContext,
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(eraseSchema)) body: z.infer<typeof eraseSchema>,
    @Req() req: Request,
  ) {
    const result = await this.privacy.erasePatient(
      org,
      id,
      body.confirmLastName,
    );
    // Counts only: the audit log must not keep what was just erased.
    await this.log('patient.erase', id, org, user, req, result.counts);
    return result;
  }

  @Get('retention')
  @Roles('owner', 'admin')
  async retention(
    @CurrentOrg() org: OrgContext,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ) {
    const review = await this.privacy.retentionReview(org);
    await this.audit.log({
      action: 'privacy.retention_view',
      entityType: 'organization',
      entityId: org.organizationId,
      organizationId: org.organizationId,
      userId: user.id,
      client: clientInfo(req),
      metadata: { due: review.due.length },
    });
    return review;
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
      entityType: 'patient',
      entityId: id,
      organizationId: org.organizationId,
      userId: user.id,
      client: clientInfo(req),
      metadata,
    });
  }
}
