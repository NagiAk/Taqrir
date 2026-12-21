import { Body, Controller, Get, Patch, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { AuditService } from '../audit/audit.service.js';
import { CurrentOrg, CurrentUser, Roles } from '../common/decorators.js';
import { clientInfo, type AuthUser, type OrgContext } from '../common/types.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { OrgGuard } from './org.guard.js';
import { OrganizationsService } from './organizations.service.js';
import {
  updateOrganizationSchema,
  type UpdateOrganizationInput,
} from './organizations.schemas.js';

@Controller('organizations')
export class OrganizationsController {
  constructor(
    private readonly orgs: OrganizationsService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  list(@CurrentUser() user: AuthUser) {
    return this.orgs.listForUser(user.id);
  }

  @Get('current')
  @UseGuards(OrgGuard)
  async current(@CurrentOrg() org: OrgContext) {
    return { ...(await this.orgs.get(org.organizationId)), role: org.role };
  }

  @Patch('current')
  @UseGuards(OrgGuard)
  @Roles('owner', 'admin')
  async update(
    @CurrentOrg() org: OrgContext,
    @CurrentUser() user: AuthUser,
    @Body(new ZodPipe(updateOrganizationSchema)) body: UpdateOrganizationInput,
    @Req() req: Request,
  ) {
    const updated = await this.orgs.update(org.organizationId, body, user.id);
    await this.audit.log({
      action: 'organization.update',
      entityType: 'organization',
      entityId: org.organizationId,
      organizationId: org.organizationId,
      userId: user.id,
      client: clientInfo(req),
      metadata: {
        fields: Object.keys(body),
        ...('requireTwoFactor' in body
          ? { requireTwoFactor: body.requireTwoFactor }
          : {}),
      },
    });
    return { ...updated, role: org.role };
  }
}
