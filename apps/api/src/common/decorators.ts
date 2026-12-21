import {
  createParamDecorator,
  ExecutionContext,
  SetMetadata,
} from '@nestjs/common';
import type { AppRequest, AuthUser, OrgContext, Role } from './types.js';

export const IS_PUBLIC = 'isPublic';
export const Public = () => SetMetadata(IS_PUBLIC, true);

export const ROLES = 'roles';
export const Roles = (...roles: Role[]) => SetMetadata(ROLES, roles);

export const CurrentUser = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): AuthUser =>
    ctx.switchToHttp().getRequest<AppRequest>().user!,
);

export const CurrentOrg = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): OrgContext =>
    ctx.switchToHttp().getRequest<AppRequest>().org!,
);

export const NO_IMPERSONATION = 'noImpersonation';
/** Refused while a platform admin is using the account: its security stays with its owner. */
export const NoImpersonation = () => SetMetadata(NO_IMPERSONATION, true);
