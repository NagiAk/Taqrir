import {
  ForbiddenException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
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
  changeRoleSchema,
  createInvitationSchema,
  type ChangeRoleInput,
  type CreateInvitationInput,
} from './team.schemas.js';
import { TeamService } from './team.service.js';

@Controller('organizations/current')
@UseGuards(OrgGuard)
export class TeamController {
  constructor(
    private readonly team: TeamService,
    private readonly audit: AuditService,
  ) {}

  @Get('members')
  members(@CurrentOrg() org: OrgContext) {
    return this.team.listMembers(org.organizationId);
  }

  @Patch('members/:userId')
  @Roles('owner', 'admin')
  async changeRole(
    @CurrentOrg() org: OrgContext,
    @CurrentUser() user: AuthUser,
    @Param('userId', ParseUUIDPipe) userId: string,
    @Body(new ZodPipe(changeRoleSchema)) body: ChangeRoleInput,
    @Req() req: Request,
  ) {
    const { previousRole } = await this.team.changeRole(
      org.organizationId,
      { id: user.id, role: org.role },
      userId,
      body.role,
    );
    await this.log('member.role_change', userId, org, user, req, {
      from: previousRole,
      to: body.role,
    });
    return this.team.listMembers(org.organizationId);
  }

  @Delete('members/:userId')
  @HttpCode(204)
  async remove(
    @CurrentOrg() org: OrgContext,
    @CurrentUser() user: AuthUser,
    @Param('userId', ParseUUIDPipe) userId: string,
    @Req() req: Request,
  ) {
    const { role } = await this.team.removeMember(
      org.organizationId,
      { id: user.id, role: org.role },
      userId,
    );
    await this.log(
      userId === user.id ? 'member.leave' : 'member.remove',
      userId,
      org,
      user,
      req,
      { role },
    );
  }

  @Get('invitations')
  @Roles('owner', 'admin')
  invitations(@CurrentOrg() org: OrgContext) {
    return this.team.listInvitations(org.organizationId);
  }

  @Post('invitations')
  @Roles('owner', 'admin')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  async invite(
    @CurrentOrg() org: OrgContext,
    @CurrentUser() user: AuthUser,
    @Body(new ZodPipe(createInvitationSchema)) body: CreateInvitationInput,
    @Req() req: Request,
  ) {
    if (org.demo)
      throw new ForbiddenException(
        'Les invitations sont désactivées dans la démo.',
      );
    const invitation = await this.team.invite(
      org.organizationId,
      { id: user.id, role: org.role },
      body,
    );
    await this.log('invitation.create', invitation.id, org, user, req, {
      role: body.role,
      emailSent: invitation.emailSent,
    });
    return invitation;
  }

  @Delete('invitations/:id')
  @Roles('owner', 'admin')
  @HttpCode(204)
  async revoke(
    @CurrentOrg() org: OrgContext,
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: Request,
  ) {
    await this.team.revoke(org.organizationId, id);
    await this.log('invitation.revoke', id, org, user, req);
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
      entityType: action.startsWith('invitation') ? 'invitation' : 'membership',
      entityId: id,
      organizationId: org.organizationId,
      userId: user.id,
      client: clientInfo(req),
      metadata,
    });
  }
}

@Controller('invitations')
@Throttle({ default: { limit: 30, ttl: 60_000 } })
export class InvitationsController {
  constructor(
    private readonly team: TeamService,
    private readonly audit: AuditService,
  ) {}

  @Public()
  @Get(':token')
  lookup(@Param('token') token: string) {
    return this.team.lookup(token);
  }

  @Post(':token/accept')
  @HttpCode(200)
  async accept(
    @Param('token') token: string,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ) {
    const joined = await this.team.accept(token, user);
    await this.audit.log({
      action: 'invitation.accept',
      entityType: 'membership',
      entityId: user.id,
      organizationId: joined.organizationId,
      userId: user.id,
      client: clientInfo(req),
      metadata: { role: joined.role },
    });
    return joined;
  }
}
