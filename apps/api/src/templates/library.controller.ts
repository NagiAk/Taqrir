import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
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
import { LibraryService } from './library.service.js';
import {
  listLibraryQuery,
  publishTemplateSchema,
  removeLibrarySchema,
  type ListLibraryQuery,
  type PublishTemplateInput,
} from './templates.schemas.js';

const EDITORS = ['owner', 'admin', 'practitioner'] as const;

@Controller('templates/:id/library')
@UseGuards(OrgGuard)
export class TemplateLibraryController {
  constructor(
    private readonly library: LibraryService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  status(
    @CurrentOrg() org: OrgContext,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.library.status(org, id);
  }

  @Put()
  @Roles(...EDITORS)
  async publish(
    @CurrentOrg() org: OrgContext,
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(publishTemplateSchema)) body: PublishTemplateInput,
    @Req() req: Request,
  ) {
    const status = await this.library.publish(org, user.id, id, body);
    await log(this.audit, 'library.publish', status!.id, org, user, req, {
      templateId: id,
      version: status!.sourceVersion,
    });
    return status;
  }

  @Delete()
  @Roles(...EDITORS)
  async withdraw(
    @CurrentOrg() org: OrgContext,
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: Request,
  ) {
    const status = await this.library.withdraw(org, id);
    if (status)
      await log(this.audit, 'library.withdraw', status.id, org, user, req, {
        templateId: id,
      });
    return status;
  }
}

@Controller('library')
@UseGuards(OrgGuard)
export class LibraryController {
  constructor(
    private readonly library: LibraryService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  list(
    @CurrentOrg() org: OrgContext,
    @Query(new ZodPipe(listLibraryQuery)) q: ListLibraryQuery,
  ) {
    return this.library.list(org, q);
  }

  @Get(':id')
  get(@CurrentOrg() org: OrgContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.library.get(org, id);
  }

  @Post(':id/copy')
  @Roles(...EDITORS)
  async copy(
    @CurrentOrg() org: OrgContext,
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: Request,
  ) {
    const created = await this.library.copy(org, user.id, id);
    await log(this.audit, 'library.copy', id, org, user, req, {
      templateId: created.id,
    });
    return created;
  }

  @Post(':id/remove')
  async remove(
    @CurrentOrg() org: OrgContext,
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(removeLibrarySchema)) body: { reason: string },
    @Req() req: Request,
  ) {
    const removed = await this.library.remove(user.id, id, body.reason);
    await log(this.audit, 'library.remove', id, org, user, req, {
      reason: body.reason,
      authorOrganizationId: removed.organizationId,
    });
    return { removed: true };
  }
}

function log(
  audit: AuditService,
  action: string,
  id: string,
  org: OrgContext,
  user: AuthUser,
  req: Request,
  metadata?: Record<string, unknown>,
) {
  return audit.log({
    action,
    entityType: 'library_template',
    entityId: id,
    organizationId: org.organizationId,
    userId: user.id,
    client: clientInfo(req),
    metadata,
  });
}
