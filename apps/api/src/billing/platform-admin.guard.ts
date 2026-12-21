import {
  CanActivate,
  ExecutionContext,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import type { AppRequest } from '../common/types.js';
import { BillingService } from './billing.service.js';

/** Taqrir's own staff only. Others get a 404: the admin area isn't advertised. */
@Injectable()
export class PlatformAdminGuard implements CanActivate {
  constructor(private readonly billing: BillingService) {}

  async canActivate(ctx: ExecutionContext) {
    const req = ctx.switchToHttp().getRequest<AppRequest>();
    if (!req.user) throw new UnauthorizedException();
    // Admin rights never pass through a support access, whoever's account it is.
    if (req.user.impersonation) throw new NotFoundException();
    if (!(await this.billing.isPlatformAdmin(req.user.id)))
      throw new NotFoundException();
    return true;
  }
}
