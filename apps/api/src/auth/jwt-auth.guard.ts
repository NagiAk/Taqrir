import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { and, eq, gt, isNull } from 'drizzle-orm';
import { IS_PUBLIC, NO_IMPERSONATION } from '../common/decorators.js';
import { requestContext } from '../common/request-context.js';
import type { AppRequest } from '../common/types.js';
import { DB, type Db } from '../db/db.module.js';
import { impersonations } from '../db/schema.js';

type Payload = {
  sub: string;
  email: string;
  typ: string;
  imp?: string;
  act?: string;
};

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly jwt: JwtService,
    @Inject(DB) private readonly db: Db,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const targets = [ctx.getHandler(), ctx.getClass()];
    const isPublic = this.reflector.getAllAndOverride<boolean>(
      IS_PUBLIC,
      targets,
    );
    if (isPublic) return true;

    const req = ctx.switchToHttp().getRequest<AppRequest>();
    const [type, token] = (req.headers.authorization ?? '').split(' ');
    if (type !== 'Bearer' || !token) throw new UnauthorizedException();

    let payload: Payload;
    try {
      payload = await this.jwt.verifyAsync<Payload>(token);
      if (payload.typ !== 'access') throw new Error('wrong token type');
    } catch {
      throw new UnauthorizedException();
    }
    req.user = { id: payload.sub, email: payload.email };

    if (payload.imp) {
      // Checked on every request, so ending the access (or its expiry) takes effect at once.
      const [live] = await this.db
        .select({ adminId: impersonations.adminId })
        .from(impersonations)
        .where(
          and(
            eq(impersonations.id, payload.imp),
            eq(impersonations.userId, payload.sub),
            isNull(impersonations.endedAt),
            gt(impersonations.expiresAt, new Date()),
          ),
        );
      if (!live)
        throw new UnauthorizedException({
          message: 'L’accès au compte est terminé.',
          code: 'impersonation_ended',
        });
      req.user.impersonation = { id: payload.imp, adminId: live.adminId };
      const store = requestContext.getStore();
      if (store) store.impersonatorId = live.adminId;
      if (this.reflector.getAllAndOverride<boolean>(NO_IMPERSONATION, targets))
        throw new ForbiddenException({
          message:
            'Action réservée au titulaire du compte : elle n’est pas possible pendant un accès de l’équipe Taqrir.',
          code: 'impersonation_forbidden',
        });
    }
    return true;
  }
}
