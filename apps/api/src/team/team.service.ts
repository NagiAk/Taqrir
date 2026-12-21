import {
  ConflictException,
  ForbiddenException,
  GoneException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { and, asc, count, desc, eq, gt, inArray, isNull } from 'drizzle-orm';
import { createHash, randomBytes } from 'node:crypto';
import { v7 as uuidv7 } from 'uuid';
import type { Role } from '../common/types.js';
import type { Env } from '../config.js';
import { DB, type Db } from '../db/db.module.js';
import {
  categories,
  categoryMembers,
  invitations,
  memberships,
  organizations,
  users,
} from '../db/schema.js';
import { MailService } from '../mail/mail.service.js';
import { invitationMail } from '../mail/templates.js';
import type { CreateInvitationInput } from './team.schemas.js';

const ROLE_NAMES: Record<string, string> = {
  admin: 'administrateur',
  practitioner: 'praticien',
  assistant: 'assistant',
};

export const INVITATION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

const hashToken = (token: string) =>
  createHash('sha256').update(token).digest('hex');

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];
type Invitation = typeof invitations.$inferSelect;
export type InvitationStatus = 'pending' | 'accepted' | 'revoked' | 'expired';

const statusOf = (i: Invitation): InvitationStatus =>
  i.acceptedAt
    ? 'accepted'
    : i.revokedAt
      ? 'revoked'
      : i.expiresAt.getTime() <= Date.now()
        ? 'expired'
        : 'pending';

@Injectable()
export class TeamService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly config: ConfigService<Env, true>,
    private readonly mail: MailService,
  ) {}

  listMembers(organizationId: string) {
    return this.db
      .select({
        userId: users.id,
        firstName: users.firstName,
        lastName: users.lastName,
        email: users.email,
        professionalTitle: users.professionalTitle,
        role: memberships.role,
        joinedAt: memberships.createdAt,
      })
      .from(memberships)
      .innerJoin(users, eq(users.id, memberships.userId))
      .where(
        and(
          eq(memberships.organizationId, organizationId),
          isNull(users.deletedAt),
        ),
      )
      .orderBy(asc(memberships.createdAt));
  }

  /**
   * Changes a member's role. Admins manage everyone but owners and can't create owners;
   * nobody changes their own role; the last owner stays an owner.
   */
  async changeRole(
    organizationId: string,
    actor: { id: string; role: Role },
    targetId: string,
    role: Role,
  ) {
    if (targetId === actor.id)
      throw new ForbiddenException(
        'Vous ne pouvez pas modifier votre propre rôle.',
      );
    const target = await this.membership(organizationId, targetId);
    this.assertCanManage(actor.role, target.role);
    if (role === 'owner' && actor.role !== 'owner') {
      throw new ForbiddenException(
        'Seul un titulaire peut nommer un autre titulaire.',
      );
    }
    if (target.role === 'owner' && role !== 'owner')
      await this.assertNotLastOwner(organizationId);
    await this.db
      .update(memberships)
      .set({ role })
      .where(
        and(
          eq(memberships.organizationId, organizationId),
          eq(memberships.userId, targetId),
        ),
      );
    return { previousRole: target.role };
  }

  async removeMember(
    organizationId: string,
    actor: { id: string; role: Role },
    targetId: string,
  ) {
    const target = await this.membership(organizationId, targetId);
    if (targetId !== actor.id) this.assertCanManage(actor.role, target.role);
    if (target.role === 'owner') await this.assertNotLastOwner(organizationId);
    await this.db.transaction(async (tx) => {
      const ids = (
        await tx
          .select({ id: categories.id })
          .from(categories)
          .where(eq(categories.organizationId, organizationId))
      ).map((c) => c.id);
      if (ids.length)
        await tx
          .delete(categoryMembers)
          .where(
            and(
              eq(categoryMembers.userId, targetId),
              inArray(categoryMembers.categoryId, ids),
            ),
          );
      await tx
        .delete(memberships)
        .where(
          and(
            eq(memberships.organizationId, organizationId),
            eq(memberships.userId, targetId),
          ),
        );
    });
    return { role: target.role };
  }

  private assertCanManage(actorRole: Role, targetRole: Role) {
    if (actorRole !== 'owner' && actorRole !== 'admin')
      throw new ForbiddenException('Your role does not allow this action');
    if (targetRole === 'owner' && actorRole !== 'owner') {
      throw new ForbiddenException(
        'Seul un titulaire peut modifier un autre titulaire.',
      );
    }
  }

  private async assertNotLastOwner(organizationId: string) {
    const [{ n }] = await this.db
      .select({ n: count() })
      .from(memberships)
      .where(
        and(
          eq(memberships.organizationId, organizationId),
          eq(memberships.role, 'owner'),
        ),
      );
    if (n <= 1) {
      throw new ConflictException({
        message:
          'Le cabinet doit garder au moins un titulaire. Nommez-en un autre d’abord.',
        code: 'last_owner',
      });
    }
  }

  private async membership(organizationId: string, userId: string) {
    const [m] = await this.db
      .select({ role: memberships.role })
      .from(memberships)
      .where(
        and(
          eq(memberships.organizationId, organizationId),
          eq(memberships.userId, userId),
        ),
      );
    if (!m) throw new NotFoundException('Member not found');
    return m;
  }

  listInvitations(organizationId: string) {
    return this.db
      .select({
        id: invitations.id,
        email: invitations.email,
        role: invitations.role,
        expiresAt: invitations.expiresAt,
        createdAt: invitations.createdAt,
        invitedBy: { firstName: users.firstName, lastName: users.lastName },
      })
      .from(invitations)
      .innerJoin(users, eq(users.id, invitations.invitedById))
      .where(
        and(
          eq(invitations.organizationId, organizationId),
          isNull(invitations.acceptedAt),
          isNull(invitations.revokedAt),
          gt(invitations.expiresAt, new Date()),
        ),
      )
      .orderBy(desc(invitations.createdAt));
  }

  /**
   * Creates an invitation and returns its link. The raw token exists only in this
   * response: inviting the same address again replaces the previous link.
   */
  async invite(
    organizationId: string,
    actor: { id: string; role: Role },
    input: CreateInvitationInput,
  ) {
    const [inviter] = await this.db
      .select({ verified: users.emailVerifiedAt })
      .from(users)
      .where(eq(users.id, actor.id));
    if (!inviter?.verified) {
      throw new ForbiddenException({
        message:
          'Confirmez d’abord votre adresse e-mail (lien envoyé à l’inscription) pour inviter des collègues.',
        code: 'email_unverified',
      });
    }
    if (
      input.role === 'admin' &&
      actor.role !== 'owner' &&
      actor.role !== 'admin'
    ) {
      throw new ForbiddenException('Your role does not allow this action');
    }
    const [member] = await this.db
      .select({ id: users.id })
      .from(users)
      .innerJoin(memberships, eq(memberships.userId, users.id))
      .where(
        and(
          eq(users.email, input.email),
          eq(memberships.organizationId, organizationId),
        ),
      );
    if (member) {
      throw new ConflictException({
        message: 'Cette personne fait déjà partie du cabinet.',
        code: 'already_member',
      });
    }

    const token = randomBytes(32).toString('base64url');
    const id = uuidv7();
    const now = new Date();
    await this.db.transaction(async (tx) => {
      await tx
        .update(invitations)
        .set({ revokedAt: now })
        .where(
          and(
            eq(invitations.organizationId, organizationId),
            eq(invitations.email, input.email),
            isNull(invitations.acceptedAt),
            isNull(invitations.revokedAt),
          ),
        );
      await tx.insert(invitations).values({
        id,
        organizationId,
        email: input.email,
        role: input.role,
        tokenHash: hashToken(token),
        invitedById: actor.id,
        expiresAt: new Date(now.getTime() + INVITATION_TTL_MS),
      });
    });
    const [created] = (await this.listInvitations(organizationId)).filter(
      (i) => i.id === id,
    );
    const acceptUrl = `${this.config.get('WEB_ORIGIN', { infer: true })}/invite/${token}`;
    const [org] = await this.db
      .select({ name: organizations.name })
      .from(organizations)
      .where(eq(organizations.id, organizationId));
    const emailSent = await this.mail.send(
      invitationMail({
        to: input.email,
        inviter: `${created.invitedBy.firstName} ${created.invitedBy.lastName}`,
        organization: org.name,
        role: ROLE_NAMES[input.role],
        url: acceptUrl,
      }),
    );
    return { ...created, acceptUrl, emailSent };
  }

  async revoke(organizationId: string, invitationId: string) {
    const [inv] = await this.db
      .select()
      .from(invitations)
      .where(
        and(
          eq(invitations.id, invitationId),
          eq(invitations.organizationId, organizationId),
        ),
      );
    if (!inv) throw new NotFoundException('Invitation not found');
    if (statusOf(inv) !== 'pending')
      throw new ConflictException('Cette invitation n’est plus active.');
    await this.db
      .update(invitations)
      .set({ revokedAt: new Date() })
      .where(eq(invitations.id, inv.id));
  }

  async lookup(token: string) {
    const inv = await this.byToken(token);
    const [org] = await this.db
      .select({ name: organizations.name, city: organizations.city })
      .from(organizations)
      .where(eq(organizations.id, inv.organizationId));
    const [inviter] = await this.db
      .select({ firstName: users.firstName, lastName: users.lastName })
      .from(users)
      .where(eq(users.id, inv.invitedById));
    const [account] = await this.db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, inv.email));
    return {
      organization: org,
      invitedBy: inviter,
      email: inv.email,
      role: inv.role,
      status: statusOf(inv),
      expiresAt: inv.expiresAt,
      hasAccount: !!account,
    };
  }

  async accept(token: string, user: { id: string; email: string }) {
    const inv = await this.byToken(token);
    if (inv.email !== user.email.toLowerCase()) {
      throw new ForbiddenException({
        message: `Cette invitation a été envoyée à ${inv.email}. Connectez-vous avec ce compte pour l’accepter.`,
        code: 'email_mismatch',
      });
    }
    await this.db.transaction((tx) => this.consume(tx, inv, user.id));
    return { organizationId: inv.organizationId, role: inv.role };
  }

  /**
   * Marks the invitation used and adds the membership, inside the caller's transaction.
   * The conditional update makes a second, concurrent accept fail cleanly.
   */
  async consume(tx: Tx, inv: Invitation, userId: string) {
    const status = statusOf(inv);
    if (status !== 'pending') throw this.unusable(status);
    const [result] = await tx
      .update(invitations)
      .set({ acceptedAt: new Date(), acceptedById: userId })
      .where(
        and(
          eq(invitations.id, inv.id),
          isNull(invitations.acceptedAt),
          isNull(invitations.revokedAt),
        ),
      );
    if (result.affectedRows !== 1) throw this.unusable('accepted');

    const [existing] = await tx
      .select({ id: memberships.id })
      .from(memberships)
      .where(
        and(
          eq(memberships.organizationId, inv.organizationId),
          eq(memberships.userId, userId),
        ),
      );
    if (!existing)
      await tx
        .insert(memberships)
        .values({ organizationId: inv.organizationId, userId, role: inv.role });
  }

  async byToken(token: string): Promise<Invitation> {
    if (!/^[A-Za-z0-9_-]{20,100}$/.test(token))
      throw new NotFoundException('Invitation not found');
    const [inv] = await this.db
      .select()
      .from(invitations)
      .where(eq(invitations.tokenHash, hashToken(token)));
    if (!inv) throw new NotFoundException('Invitation not found');
    return inv;
  }

  private unusable(status: InvitationStatus) {
    const messages: Record<InvitationStatus, string> = {
      pending: '',
      accepted: 'Cette invitation a déjà été utilisée.',
      revoked:
        'Cette invitation a été annulée. Demandez un nouveau lien au cabinet.',
      expired:
        'Cette invitation a expiré. Demandez un nouveau lien au cabinet.',
    };
    return status === 'accepted'
      ? new ConflictException({
          message: messages.accepted,
          code: 'invitation_accepted',
        })
      : new GoneException({
          message: messages[status],
          code: `invitation_${status}`,
        });
  }
}
