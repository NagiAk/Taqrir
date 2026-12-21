import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import { AuditService } from '../audit/audit.service.js';
import { CurrentOrg, CurrentUser, Roles } from '../common/decorators.js';
import { clientInfo, type AuthUser, type OrgContext } from '../common/types.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { OrgGuard } from '../organizations/org.guard.js';
import {
  createTemplateSchema,
  duplicateTemplateSchema,
  type CreateTemplateInput,
  listTemplatesQuery,
  updateTemplateSchema,
  type UpdateTemplateInput,
} from './templates.schemas.js';
import {
  generateTemplateSchema,
  type GenerateTemplateInput,
} from './template-builder.js';
import { TemplateBuilderService } from './template-builder.service.js';
import { TemplatesService } from './templates.service.js';

const EDITORS = ['owner', 'admin', 'practitioner'] as const;

@Controller('templates')
@UseGuards(OrgGuard)
export class TemplatesController {
  constructor(
    private readonly templates: TemplatesService,
    private readonly builder: TemplateBuilderService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  list(
    @CurrentOrg() org: OrgContext,
    @Query(new ZodPipe(listTemplatesQuery))
    query: { profession?: 'speech_therapy' | 'psychology' },
  ) {
    return this.templates.list(org, query.profession);
  }

  @Post()
  @Roles(...EDITORS)
  async create(
    @CurrentOrg() org: OrgContext,
    @CurrentUser() user: AuthUser,
    @Body(new ZodPipe(createTemplateSchema)) body: CreateTemplateInput,
    @Req() req: Request,
  ) {
    const created = await this.templates.create(org, user.id, body);
    await this.log('template.create', created.id, org, user, req);
    return created;
  }

  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('generate')
  @HttpCode(200)
  @Roles(...EDITORS)
  async generate(
    @CurrentOrg() org: OrgContext,
    @CurrentUser() user: AuthUser,
    @Body(new ZodPipe(generateTemplateSchema)) body: GenerateTemplateInput,
    @Req() req: Request,
  ) {
    const result = await this.builder.generate(org, user.id, body);
    await this.audit.log({
      action: 'template.generate',
      entityType: 'template',
      entityId: null,
      organizationId: org.organizationId,
      userId: user.id,
      client: clientInfo(req),
      metadata: {
        profession: body.profession,
        withExample: !!body.example,
        source: result.source,
      },
    });
    return result;
  }

  @Get(':id')
  get(@CurrentOrg() org: OrgContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.templates.get(org, id);
  }

  @Post(':id/duplicate')
  @Roles(...EDITORS)
  async duplicate(
    @CurrentOrg() org: OrgContext,
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(duplicateTemplateSchema)) body: { title?: string },
    @Req() req: Request,
  ) {
    const created = await this.templates.duplicate(
      org,
      user.id,
      id,
      body.title,
    );
    await this.log('template.duplicate', created.id, org, user, req, {
      sourceId: id,
    });
    return created;
  }

  @Patch(':id')
  @Roles(...EDITORS)
  async update(
    @CurrentOrg() org: OrgContext,
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(updateTemplateSchema)) body: UpdateTemplateInput,
    @Req() req: Request,
  ) {
    const updated = await this.templates.update(org, user.id, id, body);
    await this.log('template.update', id, org, user, req, {
      fields: Object.keys(body),
      version: updated.version,
    });
    return updated;
  }

  @Delete(':id')
  @Roles(...EDITORS)
  @HttpCode(204)
  async archive(
    @CurrentOrg() org: OrgContext,
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: Request,
  ) {
    await this.templates.archive(org, id);
    await this.log('template.archive', id, org, user, req);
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
      entityType: 'template',
      entityId: id,
      organizationId: org.organizationId,
      userId: user.id,
      client: clientInfo(req),
      metadata,
    });
  }
}
