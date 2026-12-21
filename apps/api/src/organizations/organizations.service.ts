import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, asc, eq, isNull } from 'drizzle-orm';
import { DB, type Db } from '../db/db.module.js';
import {
  categories,
  categoryMembers,
  memberships,
  organizations,
  users,
} from '../db/schema.js';
import type { OrgContext, Role } from '../common/types.js';
import type { UpdateOrganizationInput } from './organizations.schemas.js';

const orgColumns = {
  id: organizations.id,
  name: organizations.name,
  kind: organizations.kind,
  city: organizations.city,
  address: organizations.address,
  phone: organizations.phone,
  email: organizations.email,
  country: organizations.country,
  defaultReportLanguage: organizations.defaultReportLanguage,
  requireTwoFactor: organizations.requireTwoFactor,
  retentionYears: organizations.retentionYears,
  ice: organizations.ice,
  taxId: organizations.taxId,
  professionalTaxId: organizations.professionalTaxId,
  invoiceNote: organizations.invoiceNote,
  demoExpiresAt: organizations.demoExpiresAt,
  createdAt: organizations.createdAt,
};

@Injectable()
export class OrganizationsService {
  constructor(@Inject(DB) private readonly db: Db) {}

  listForUser(userId: string) {
    return this.db
      .select({ ...orgColumns, role: memberships.role })
      .from(memberships)
      .innerJoin(
        organizations,
        eq(organizations.id, memberships.organizationId),
      )
      .where(
        and(eq(memberships.userId, userId), isNull(organizations.deletedAt)),
      )
      .orderBy(asc(memberships.createdAt));
  }

  findMemberships(userId: string, organizationId?: string) {
    return this.db
      .select({
        organizationId: memberships.organizationId,
        role: memberships.role,
        requireTwoFactor: organizations.requireTwoFactor,
        demoExpiresAt: organizations.demoExpiresAt,
        userTwoFactor: users.twoFactorMethod,
      })
      .from(memberships)
      .innerJoin(
        organizations,
        eq(organizations.id, memberships.organizationId),
      )
      .innerJoin(users, eq(users.id, memberships.userId))
      .where(
        and(
          eq(memberships.userId, userId),
          isNull(organizations.deletedAt),
          organizationId
            ? eq(memberships.organizationId, organizationId)
            : undefined,
        ),
      ) as Promise<
      {
        organizationId: string;
        role: Role;
        requireTwoFactor: boolean;
        userTwoFactor: string;
        demoExpiresAt: Date | null;
      }[]
    >;
  }

  async resolveContext(
    userId: string,
    requested: string | undefined,
    roles?: Role[],
  ): Promise<OrgContext> {
    const found = await this.findMemberships(userId, requested);
    if (!requested && found.length > 1) {
      throw new BadRequestException(
        'Header x-organization-id is required when you belong to several organizations',
      );
    }
    const membership = found[0];
    if (!membership)
      throw new ForbiddenException('You are not a member of this organization');
    if (roles?.length && !roles.includes(membership.role))
      throw new ForbiddenException('Your role does not allow this action');
    if (membership.requireTwoFactor && membership.userTwoFactor !== 'totp') {
      throw new ForbiddenException({
        message:
          'Ce cabinet exige la double authentification : activez-la dans votre compte.',
        code: 'two_factor_required',
      });
    }
    return {
      organizationId: membership.organizationId,
      role: membership.role,
      userId,
      demo: !!membership.demoExpiresAt,
      ...(await this.categoriesOf(userId, membership.organizationId)),
    };
  }

  async categoriesOf(userId: string, organizationId: string) {
    const rows = await this.db
      .select({
        id: categoryMembers.categoryId,
        isLead: categoryMembers.isLead,
      })
      .from(categoryMembers)
      .innerJoin(categories, eq(categories.id, categoryMembers.categoryId))
      .where(
        and(
          eq(categoryMembers.userId, userId),
          eq(categories.organizationId, organizationId),
        ),
      );
    return {
      categoryIds: rows.map((r) => r.id),
      leadCategoryIds: rows.filter((r) => r.isLead).map((r) => r.id),
    };
  }

  async get(organizationId: string) {
    const [org] = await this.db
      .select(orgColumns)
      .from(organizations)
      .where(
        and(
          eq(organizations.id, organizationId),
          isNull(organizations.deletedAt),
        ),
      );
    if (!org) throw new NotFoundException('Organization not found');
    return org;
  }

  async update(
    organizationId: string,
    input: UpdateOrganizationInput,
    actorId: string,
  ) {
    if (input.requireTwoFactor) {
      // Requiring it without having it would lock the person out of the clinic straight away.
      const [actor] = await this.db
        .select({ twoFactor: users.twoFactorMethod })
        .from(users)
        .where(eq(users.id, actorId));
      if (actor?.twoFactor !== 'totp') {
        throw new ConflictException({
          message:
            'Activez d’abord la double authentification sur votre propre compte.',
          code: 'two_factor_needed_first',
        });
      }
    }
    if (Object.keys(input).length > 0) {
      await this.db
        .update(organizations)
        .set(input)
        .where(eq(organizations.id, organizationId));
    }
    return this.get(organizationId);
  }
}
