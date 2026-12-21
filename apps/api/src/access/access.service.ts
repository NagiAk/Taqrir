import {
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { DB, type Db } from '../db/db.module.js';
import { users } from '../db/schema.js';

export type AccessStatus =
  'phone_required' | 'trial' | 'active' | 'expired' | 'suspended';

export type AccessFields = {
  isPlatformAdmin: boolean;
  phoneVerifiedAt: Date | null;
  trialEndsAt: Date | null;
  paidUntil: Date | null;
  suspendedAt: Date | null;
  accessStatus: AccessStatus;
};

export const accessColumns = {
  isPlatformAdmin: users.isPlatformAdmin,
  phoneVerifiedAt: users.phoneVerifiedAt,
  trialEndsAt: users.trialEndsAt,
  paidUntil: users.paidUntil,
  suspendedAt: users.suspendedAt,
  accessStatus: users.accessStatus,
};

const DAY = 24 * 3600 * 1000;

/** Where an account stands. Every day of a trial or paid period counts, so days are rounded up. */
export function computeAccess(u: AccessFields, now = new Date()) {
  let status: AccessStatus;
  if (u.suspendedAt) status = 'suspended';
  else if (!u.phoneVerifiedAt) status = 'phone_required';
  else if (u.isPlatformAdmin) status = 'active';
  else if (u.paidUntil && u.paidUntil > now) status = 'active';
  else if (u.trialEndsAt && u.trialEndsAt > now) status = 'trial';
  else status = 'expired';

  const end =
    status === 'trial'
      ? u.trialEndsAt
      : status === 'active' && !u.isPlatformAdmin
        ? u.paidUntil
        : null;
  return {
    status,
    trialEndsAt: u.trialEndsAt?.toISOString() ?? null,
    paidUntil: u.paidUntil?.toISOString() ?? null,
    daysLeft: end
      ? Math.max(0, Math.ceil((end.getTime() - now.getTime()) / DAY))
      : null,
  };
}

export type Access = ReturnType<typeof computeAccess>;

const BLOCKED: Record<
  Exclude<AccessStatus, 'trial' | 'active'>,
  { message: string; code: string }
> = {
  phone_required: {
    message:
      'Confirmez votre numéro de mobile pour commencer votre essai gratuit.',
    code: 'phone_unverified',
  },
  expired: {
    message: 'Votre accès a expiré : abonnez-vous pour retrouver vos dossiers.',
    code: 'access_expired',
  },
  suspended: {
    message: 'Ce compte est suspendu. Contactez l’équipe Taqrir.',
    code: 'account_suspended',
  },
};

@Injectable()
export class AccessService {
  constructor(@Inject(DB) private readonly db: Db) {}

  async of(userId: string): Promise<Access> {
    const [row] = await this.db
      .select(accessColumns)
      .from(users)
      .where(eq(users.id, userId));
    if (!row) throw new NotFoundException('User not found');
    return this.sync(userId, row);
  }

  async sync(
    userId: string,
    row: AccessFields,
    now = new Date(),
  ): Promise<Access> {
    const access = computeAccess(row, now);
    if (access.status !== row.accessStatus) {
      await this.db
        .update(users)
        .set({ accessStatus: access.status })
        .where(eq(users.id, userId));
    }
    return access;
  }

  async assertAllowed(userId: string): Promise<Access> {
    const access = await this.of(userId);
    if (access.status !== 'trial' && access.status !== 'active') {
      throw new ForbiddenException({ ...BLOCKED[access.status], access });
    }
    return access;
  }
}
