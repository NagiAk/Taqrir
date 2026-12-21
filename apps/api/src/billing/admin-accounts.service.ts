import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { hash } from '@node-rs/argon2';
import {
  and,
  asc,
  count,
  eq,
  inArray,
  isNull,
  like,
  or,
  sql,
} from 'drizzle-orm';
import { createHash, randomBytes } from 'node:crypto';
import { v7 as uuidv7 } from 'uuid';
import type { Env } from '../config.js';
import { DB, type Db } from '../db/db.module.js';
import {
  categories,
  categoryMembers,
  memberships,
  organizations,
  passwordResetTokens,
  users,
} from '../db/schema.js';
import { DEMO_EMAIL_DOMAIN } from '../demo/demo-data.js';
import { MailService } from '../mail/mail.service.js';
import {
  accountCreatedMail,
  addedToOrganizationMail,
} from '../mail/templates.js';
import type { CreateAccountInput } from './billing.schemas.js';

export const WELCOME_LINK_DAYS = 7;

const sha256 = (v: string) => createHash('sha256').update(v).digest('hex');
type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];
type Person = CreateAccountInput['person'];

@Injectable()
export class AdminAccountsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly mail: MailService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  private get web() {
    return this.config.get('WEB_ORIGIN', { infer: true });
  }

  async create(input: CreateAccountInput) {
    const existing = await this.findUser(input.person.email);
    if (!existing) this.assertNewPerson(input.person);

    const userId = existing?.id ?? uuidv7();
    let organizationId: string;
    let role: 'owner' | 'admin' | 'practitioner' | 'assistant';
    let organizationName: string;
    let welcome: { url: string } | null = null;

    if (input.mode === 'organization') {
      organizationId = uuidv7();
      role = 'owner';
      organizationName = input.organization.name;
    } else {
      const org = await this.organization(input.organizationId);
      organizationId = org.id;
      role = input.role;
      organizationName = org.name;
      if (existing) {
        const [member] = await this.db
          .select({ id: memberships.id })
          .from(memberships)
          .where(
            and(
              eq(memberships.organizationId, org.id),
              eq(memberships.userId, existing.id),
            ),
          );
        if (member)
          throw new ConflictException({
            message: 'Cette personne fait déjà partie du cabinet.',
            code: 'already_member',
          });
      }
      await this.assertCategories(
        org.id,
        input.categories.map((c) => c.id),
      );
    }

    const passwordHash = existing
      ? null
      : await hash(randomBytes(32).toString('base64url'));
    await this.db.transaction(async (tx) => {
      if (!existing) {
        const p = input.person;
        await tx.insert(users).values({
          id: userId,
          email: p.email,
          passwordHash: passwordHash!,
          firstName: p.firstName!,
          lastName: p.lastName!,
          profession: p.profession ?? null,
          professionalTitle: p.professionalTitle ?? null,
          preferredLanguage: p.preferredLanguage ?? 'fr',
        });
        welcome = { url: await this.welcomeToken(tx, userId) };
      }
      if (input.mode === 'organization') {
        await tx.insert(organizations).values({
          id: organizationId,
          name: input.organization.name,
          kind: input.organization.kind,
          city: input.organization.city ?? null,
          defaultReportLanguage: input.person.preferredLanguage ?? 'fr',
        });
      }
      await tx.insert(memberships).values({ organizationId, userId, role });
      if (input.mode === 'member' && input.categories.length) {
        await tx.insert(categoryMembers).values(
          input.categories.map((c) => ({
            categoryId: c.id,
            userId,
            isLead: c.lead,
          })),
        );
      }
    });

    const firstName = existing?.firstName ?? input.person.firstName!;
    const emailSent = await this.mail.send(
      welcome
        ? accountCreatedMail({
            to: input.person.email,
            firstName,
            organization: organizationName,
            role,
            url: (welcome as { url: string }).url,
            days: WELCOME_LINK_DAYS,
          })
        : addedToOrganizationMail({
            to: input.person.email,
            firstName,
            organization: organizationName,
            role,
            url: `${this.web}/login`,
          }),
    );
    return {
      userId,
      organizationId,
      role,
      existingAccount: !!existing,
      emailSent,
      welcomeUrl: welcome ? (welcome as { url: string }).url : null,
    };
  }

  async resendWelcome(userId: string) {
    const [user] = await this.db
      .select({
        email: users.email,
        firstName: users.firstName,
        lastLoginAt: users.lastLoginAt,
        deletedAt: users.deletedAt,
      })
      .from(users)
      .where(eq(users.id, userId));
    if (!user || user.deletedAt)
      throw new NotFoundException('Account not found');
    if (user.lastLoginAt)
      throw new ConflictException({
        message:
          'Ce compte a déjà été utilisé : la personne passe par « Mot de passe oublié ».',
        code: 'account_in_use',
      });
    const [m] = await this.db
      .select({ role: memberships.role, organization: organizations.name })
      .from(memberships)
      .innerJoin(
        organizations,
        eq(organizations.id, memberships.organizationId),
      )
      .where(eq(memberships.userId, userId))
      .orderBy(asc(memberships.createdAt))
      .limit(1);
    const url = await this.db.transaction((tx) =>
      this.welcomeToken(tx, userId),
    );
    const emailSent = await this.mail.send(
      accountCreatedMail({
        to: user.email,
        firstName: user.firstName,
        organization: m?.organization ?? 'Taqrir',
        role: m?.role ?? 'practitioner',
        url,
        days: WELCOME_LINK_DAYS,
      }),
    );
    return { welcomeUrl: url, emailSent };
  }

  async listOrganizations(search?: string) {
    const term = search ? `%${search.replace(/[%_\\]/g, '\\$&')}%` : null;
    return this.db
      .select({
        id: organizations.id,
        name: organizations.name,
        kind: organizations.kind,
        city: organizations.city,
        memberCount: sql<number>`(select count(*) from memberships m where m.organization_id = organizations.id)`,
      })
      .from(organizations)
      .where(
        and(
          isNull(organizations.deletedAt),
          isNull(organizations.demoExpiresAt),
          term
            ? or(like(organizations.name, term), like(organizations.city, term))
            : undefined,
        ),
      )
      .orderBy(asc(organizations.name))
      .limit(50);
  }

  async organizationDetail(id: string) {
    const org = await this.organization(id);
    const cats = await this.db
      .select({ id: categories.id, name: categories.name })
      .from(categories)
      .where(eq(categories.organizationId, id))
      .orderBy(asc(categories.name));
    const members = await this.db
      .select({
        userId: users.id,
        firstName: users.firstName,
        lastName: users.lastName,
        email: users.email,
        role: memberships.role,
        lastLoginAt: users.lastLoginAt,
      })
      .from(memberships)
      .innerJoin(users, eq(users.id, memberships.userId))
      .where(and(eq(memberships.organizationId, id), isNull(users.deletedAt)))
      .orderBy(asc(memberships.createdAt));
    const links = cats.length
      ? await this.db
          .select({
            categoryId: categoryMembers.categoryId,
            userId: categoryMembers.userId,
            lead: categoryMembers.isLead,
          })
          .from(categoryMembers)
          .where(
            inArray(
              categoryMembers.categoryId,
              cats.map((c) => c.id),
            ),
          )
      : [];
    return {
      ...org,
      categories: cats,
      members: members.map((m) => ({
        ...m,
        categories: links
          .filter((l) => l.userId === m.userId)
          .map((l) => ({ id: l.categoryId, lead: l.lead })),
      })),
    };
  }

  private async welcomeToken(tx: Tx, userId: string) {
    const token = randomBytes(32).toString('base64url');
    // Only the newest link works.
    await tx
      .update(passwordResetTokens)
      .set({ usedAt: new Date() })
      .where(
        and(
          eq(passwordResetTokens.userId, userId),
          isNull(passwordResetTokens.usedAt),
        ),
      );
    await tx.insert(passwordResetTokens).values({
      userId,
      tokenHash: sha256(token),
      expiresAt: new Date(Date.now() + WELCOME_LINK_DAYS * 24 * 60 * 60 * 1000),
    });
    return `${this.web}/reset-password/${token}?welcome=1`;
  }

  private async findUser(email: string) {
    const [u] = await this.db
      .select({
        id: users.id,
        firstName: users.firstName,
        deletedAt: users.deletedAt,
      })
      .from(users)
      .where(eq(users.email, email));
    if (u?.deletedAt)
      throw new ConflictException({
        message: 'Le compte de cette adresse a été supprimé.',
        code: 'account_deleted',
      });
    return u ?? null;
  }

  private assertNewPerson(p: Person) {
    if (p.email.endsWith(`@${DEMO_EMAIL_DOMAIN}`))
      throw new BadRequestException('Adresse réservée à la démo.');
    if (!p.firstName || !p.lastName)
      throw new BadRequestException({
        message: 'Prénom et nom sont requis pour un nouveau compte.',
        code: 'names_required',
      });
  }

  private async organization(id: string) {
    const [org] = await this.db
      .select({
        id: organizations.id,
        name: organizations.name,
        kind: organizations.kind,
        city: organizations.city,
      })
      .from(organizations)
      .where(
        and(
          eq(organizations.id, id),
          isNull(organizations.deletedAt),
          isNull(organizations.demoExpiresAt),
        ),
      );
    if (!org) throw new NotFoundException('Cabinet introuvable.');
    return org;
  }

  private async assertCategories(organizationId: string, ids: string[]) {
    const unique = [...new Set(ids)];
    if (unique.length !== ids.length)
      throw new BadRequestException('Catégorie en double.');
    if (!unique.length) return;
    const [{ n }] = await this.db
      .select({ n: count() })
      .from(categories)
      .where(
        and(
          eq(categories.organizationId, organizationId),
          inArray(categories.id, unique),
        ),
      );
    if (n !== unique.length)
      throw new BadRequestException('Catégorie inconnue pour ce cabinet.');
  }
}
