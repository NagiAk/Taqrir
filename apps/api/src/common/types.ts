import type { Request } from 'express';

export type Role = 'owner' | 'admin' | 'practitioner' | 'assistant';
export type AuthUser = {
  id: string;
  email: string;
  impersonation?: { id: string; adminId: string };
};
export type OrgContext = {
  organizationId: string;
  role: Role;
  userId: string;
  categoryIds: string[];
  leadCategoryIds: string[];
  /** A demo clinic: no AI calls, no text messages or e-mails to the outside. */
  demo?: boolean;
};

export const seesAllPatients = (org: Pick<OrgContext, 'role'>) =>
  org.role === 'owner' || org.role === 'admin';
export type ClientInfo = { ip: string | null; userAgent: string | null };

export interface AppRequest extends Request {
  user?: AuthUser;
  org?: OrgContext;
}

export function clientInfo(req: Request): ClientInfo {
  return {
    ip: req.ip ?? null,
    userAgent: req.headers['user-agent']?.slice(0, 255) ?? null,
  };
}
