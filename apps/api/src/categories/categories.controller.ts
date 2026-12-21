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
  Put,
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
  createCategorySchema,
  renameCategorySchema,
  setMemberSchema,
} from './categories.schemas.js';
import { CategoriesService } from './categories.service.js';

@Controller('organizations/current/categories')
@UseGuards(OrgGuard)
export class CategoriesController {
  constructor(
    private readonly categories: CategoriesService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  list(@CurrentOrg() org: OrgContext) {
    return this.categories.list(org.organizationId);
  }

  @Get('overview')
  overview(@CurrentOrg() org: OrgContext) {
    return this.categories.overview(org);
  }

  @Post()
  @Roles('owner', 'admin')
  async create(
    @CurrentOrg() org: OrgContext,
    @CurrentUser() user: AuthUser,
    @Body(new ZodPipe(createCategorySchema)) body: { name: string },
    @Req() req: Request,
  ) {
    const cat = await this.categories.create(org.organizationId, body.name);
    await this.log('category.create', cat.id, org, user, req, {
      name: body.name,
    });
    return cat;
  }

  @Patch(':id')
  @Roles('owner', 'admin')
  async rename(
    @CurrentOrg() org: OrgContext,
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(renameCategorySchema)) body: { name: string },
    @Req() req: Request,
  ) {
    const cat = await this.categories.rename(org.organizationId, id, body.name);
    await this.log('category.rename', id, org, user, req, { name: body.name });
    return cat;
  }

  @Delete(':id')
  @Roles('owner', 'admin')
  @HttpCode(204)
  async remove(
    @CurrentOrg() org: OrgContext,
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: Request,
  ) {
    await this.categories.remove(org.organizationId, id);
    await this.log('category.delete', id, org, user, req);
  }

  @Put(':id/members/:userId')
  async setMember(
    @CurrentOrg() org: OrgContext,
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('userId', ParseUUIDPipe) userId: string,
    @Body(new ZodPipe(setMemberSchema)) body: { isLead?: boolean },
    @Req() req: Request,
  ) {
    const res = await this.categories.setMember(org, id, userId, body.isLead);
    await this.log('category.member_set', id, org, user, req, {
      memberId: userId,
      ...body,
      added: res.added,
    });
    return this.categories.list(org.organizationId);
  }

  @Delete(':id/members/:userId')
  async removeMember(
    @CurrentOrg() org: OrgContext,
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('userId', ParseUUIDPipe) userId: string,
    @Req() req: Request,
  ) {
    await this.categories.removeMember(org, id, userId);
    await this.log('category.member_remove', id, org, user, req, {
      memberId: userId,
    });
    return this.categories.list(org.organizationId);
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
      entityType: 'category',
      entityId: id,
      organizationId: org.organizationId,
      userId: user.id,
      client: clientInfo(req),
      metadata,
    });
  }
}
