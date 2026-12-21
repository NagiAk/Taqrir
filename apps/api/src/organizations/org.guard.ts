import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ROLES } from '../common/decorators.js';
import type { AppRequest, Role } from '../common/types.js';
import { AccessService } from '../access/access.service.js';
import { OrganizationsService } from './organizations.service.js';

export const ORG_HEADER = 'x-organization-id';

/**
 * Resolves which organization (clinic) the request acts in and checks the user belongs to it.
 * The client sends `X-Organization-Id`; it may be omitted when the user has exactly one.
 * Every query on clinic data must then filter by `req.org.organizationId`.
 */
@Injectable()
export class OrgGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly orgs: OrganizationsService,
    private readonly access: AccessService,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest<AppRequest>();
    if (!req.user) throw new UnauthorizedException();
    await this.access.assertAllowed(req.user.id);

    const allowed = this.reflector.getAllAndOverride<Role[] | undefined>(
      ROLES,
      [ctx.getHandler(), ctx.getClass()],
    );
    req.org = await this.orgs.resolveContext(
      req.user.id,
      req.header(ORG_HEADER)?.trim() || undefined,
      allowed,
    );
    return true;
  }
}
