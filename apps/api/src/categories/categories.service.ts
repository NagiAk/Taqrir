import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, asc, count, eq, inArray, isNull, ne, sql } from 'drizzle-orm';
import { v7 as uuidv7 } from 'uuid';
import { seesAllPatients, type OrgContext } from '../common/types.js';
import { DB, type Db } from '../db/db.module.js';
import {
  assessmentSessions,
  categories,
  categoryMembers,
  memberships,
  patientCategories,
  patients,
  reports,
  templates,
  users,
} from '../db/schema.js';
import { assertManagesCategory } from './access.js';

function isDuplicateEntry(err: unknown): boolean {
  const e = err as { code?: string; cause?: { code?: string } };
  return e?.code === 'ER_DUP_ENTRY' || e?.cause?.code === 'ER_DUP_ENTRY';
}

const DUPLICATE = {
  message: 'Une catégorie porte déjà ce nom.',
  code: 'category_exists',
};

type Stats = {
  patientCount: number;
  openSessions: number;
  sessionsLast30Days: number;
  draftReports: number;
  lastActivityAt: string | null;
};
const EMPTY: Stats = {
  patientCount: 0,
  openSessions: 0,
  sessionsLast30Days: 0,
  draftReports: 0,
  lastActivityAt: null,
};

@Injectable()
export class CategoriesService {
  constructor(@Inject(DB) private readonly db: Db) {}

  async list(organizationId: string) {
    const cats = await this.db
      .select()
      .from(categories)
      .where(eq(categories.organizationId, organizationId))
      .orderBy(asc(categories.name));
    if (!cats.length) return [];
    const ids = cats.map((c) => c.id);
    const [members, patientCounts, templateCounts] = await Promise.all([
      this.db
        .select({
          categoryId: categoryMembers.categoryId,
          isLead: categoryMembers.isLead,
          userId: users.id,
          firstName: users.firstName,
          lastName: users.lastName,
          email: users.email,
          role: memberships.role,
        })
        .from(categoryMembers)
        .innerJoin(users, eq(users.id, categoryMembers.userId))
        .innerJoin(
          memberships,
          and(
            eq(memberships.userId, users.id),
            eq(memberships.organizationId, organizationId),
          ),
        )
        .where(inArray(categoryMembers.categoryId, ids))
        .orderBy(asc(users.lastName), asc(users.firstName)),
      this.db
        .select({ id: patientCategories.categoryId, n: count() })
        .from(patientCategories)
        .where(inArray(patientCategories.categoryId, ids))
        .groupBy(patientCategories.categoryId),
      this.db
        .select({ id: templates.categoryId, n: count() })
        .from(templates)
        .where(inArray(templates.categoryId, ids))
        .groupBy(templates.categoryId),
    ]);
    const pc = new Map(patientCounts.map((r) => [r.id, r.n]));
    const tc = new Map(templateCounts.map((r) => [r.id, r.n]));
    return cats.map((c) => ({
      id: c.id,
      name: c.name,
      patientCount: pc.get(c.id) ?? 0,
      templateCount: tc.get(c.id) ?? 0,
      members: members
        .filter((m) => m.categoryId === c.id)
        .map(({ categoryId: _c, ...m }) => m)
        .sort((a, b) => Number(b.isLead) - Number(a.isLead)),
    }));
  }

  async overview(org: OrgContext) {
    const all = await this.list(org.organizationId);
    const visible = seesAllPatients(org)
      ? all
      : all.filter((c) => org.categoryIds.includes(c.id));
    const [byCategory, unassigned] = await Promise.all([
      this.categoryStats(visible.map((c) => c.id)),
      all.length ? this.unassignedStats(org.organizationId) : null,
    ]);
    return {
      categories: visible.map((c) => ({
        id: c.id,
        name: c.name,
        isLead: org.leadCategoryIds.includes(c.id),
        isMember: org.categoryIds.includes(c.id),
        memberCount: c.members.length,
        leads: c.members
          .filter((m) => m.isLead)
          .map((m) => ({
            userId: m.userId,
            firstName: m.firstName,
            lastName: m.lastName,
          })),
        templateCount: c.templateCount,
        ...(byCategory.get(c.id) ?? EMPTY),
      })),
      unassigned,
    };
  }

  private sessionFields() {
    const since = new Date(Date.now() - 30 * 24 * 3600 * 1000);
    return {
      open: sql<
        string | null
      >`sum(case when ${assessmentSessions.status} in ('scheduled', 'in_progress') then 1 else 0 end)`,
      recent: sql<
        string | null
      >`sum(case when coalesce(${assessmentSessions.occurredAt}, ${assessmentSessions.createdAt}) >= ${since} then 1 else 0 end)`,
      drafts: sql<
        string | null
      >`count(distinct case when ${reports.status} = 'draft' then ${reports.id} end)`,
      last: sql<string | Date | null>`max(${assessmentSessions.updatedAt})`,
    };
  }

  private toStats(
    patientCount: number,
    s?: {
      open: string | null;
      recent: string | null;
      drafts: string | null;
      last: string | Date | null;
    },
  ): Stats {
    return {
      patientCount,
      openSessions: Number(s?.open ?? 0),
      sessionsLast30Days: Number(s?.recent ?? 0),
      draftReports: Number(s?.drafts ?? 0),
      lastActivityAt: s?.last ? new Date(s.last).toISOString() : null,
    };
  }

  private async categoryStats(ids: string[]) {
    const map = new Map<string, Stats>();
    if (!ids.length) return map;
    const [patientRows, sessionRows] = await Promise.all([
      this.db
        .select({ id: patientCategories.categoryId, n: count() })
        .from(patientCategories)
        .innerJoin(patients, eq(patients.id, patientCategories.patientId))
        .where(
          and(
            inArray(patientCategories.categoryId, ids),
            isNull(patients.archivedAt),
          ),
        )
        .groupBy(patientCategories.categoryId),
      this.db
        .select({ id: patientCategories.categoryId, ...this.sessionFields() })
        .from(patientCategories)
        .innerJoin(patients, eq(patients.id, patientCategories.patientId))
        .innerJoin(
          assessmentSessions,
          eq(assessmentSessions.patientId, patients.id),
        )
        .leftJoin(reports, eq(reports.sessionId, assessmentSessions.id))
        .where(
          and(
            inArray(patientCategories.categoryId, ids),
            isNull(patients.archivedAt),
            ne(assessmentSessions.status, 'cancelled'),
          ),
        )
        .groupBy(patientCategories.categoryId),
    ]);
    const patientCounts = new Map(patientRows.map((r) => [r.id, r.n]));
    for (const id of ids)
      map.set(
        id,
        this.toStats(
          patientCounts.get(id) ?? 0,
          sessionRows.find((r) => r.id === id),
        ),
      );
    return map;
  }

  private async unassignedStats(organizationId: string) {
    const none = sql`not exists (select 1 from ${patientCategories} where ${patientCategories.patientId} = ${patients.id})`;
    const active = and(
      eq(patients.organizationId, organizationId),
      isNull(patients.archivedAt),
      none,
    );
    const [[p], [s]] = await Promise.all([
      this.db.select({ n: count() }).from(patients).where(active),
      this.db
        .select(this.sessionFields())
        .from(assessmentSessions)
        .innerJoin(patients, eq(patients.id, assessmentSessions.patientId))
        .leftJoin(reports, eq(reports.sessionId, assessmentSessions.id))
        .where(and(active, ne(assessmentSessions.status, 'cancelled'))),
    ]);
    return this.toStats(p.n, s);
  }

  async create(organizationId: string, name: string) {
    const id = uuidv7();
    try {
      await this.db.insert(categories).values({ id, organizationId, name });
    } catch (err) {
      if (isDuplicateEntry(err)) throw new ConflictException(DUPLICATE);
      throw err;
    }
    return { id, name };
  }

  async rename(organizationId: string, id: string, name: string) {
    await this.find(organizationId, id);
    try {
      await this.db
        .update(categories)
        .set({ name })
        .where(eq(categories.id, id));
    } catch (err) {
      if (isDuplicateEntry(err)) throw new ConflictException(DUPLICATE);
      throw err;
    }
    return { id, name };
  }

  /**
   * Only an empty category goes: deleting one with patients would make them visible to the
   * whole clinic. Move its patients and templates first.
   */
  async remove(organizationId: string, id: string) {
    await this.find(organizationId, id);
    const [[p], [t]] = await Promise.all([
      this.db
        .select({ n: count() })
        .from(patientCategories)
        .where(eq(patientCategories.categoryId, id)),
      this.db
        .select({ n: count() })
        .from(templates)
        .where(eq(templates.categoryId, id)),
    ]);
    if (p.n || t.n) {
      throw new ConflictException({
        message: `Cette catégorie a encore ${p.n} patient(s) et ${t.n} modèle(s) : retirez-les avant de la supprimer.`,
        code: 'category_not_empty',
      });
    }
    await this.db.transaction(async (tx) => {
      await tx
        .delete(categoryMembers)
        .where(eq(categoryMembers.categoryId, id));
      await tx.delete(categories).where(eq(categories.id, id));
    });
  }

  async setMember(
    org: OrgContext,
    categoryId: string,
    userId: string,
    isLead?: boolean,
  ) {
    await this.find(org.organizationId, categoryId);
    assertManagesCategory(org, categoryId);
    if (isLead !== undefined && !seesAllPatients(org)) {
      throw new ForbiddenException({
        message:
          'Seuls le titulaire et les administrateurs nomment les responsables.',
        code: 'not_clinic_admin',
      });
    }
    const [member] = await this.db
      .select({ id: memberships.userId })
      .from(memberships)
      .where(
        and(
          eq(memberships.organizationId, org.organizationId),
          eq(memberships.userId, userId),
        ),
      );
    if (!member) throw new NotFoundException('Member not found');

    const [existing] = await this.db
      .select()
      .from(categoryMembers)
      .where(
        and(
          eq(categoryMembers.categoryId, categoryId),
          eq(categoryMembers.userId, userId),
        ),
      );
    if (existing) {
      if (isLead !== undefined && isLead !== existing.isLead) {
        await this.db
          .update(categoryMembers)
          .set({ isLead })
          .where(
            and(
              eq(categoryMembers.categoryId, categoryId),
              eq(categoryMembers.userId, userId),
            ),
          );
      }
    } else {
      await this.db
        .insert(categoryMembers)
        .values({ categoryId, userId, isLead: isLead ?? false });
    }
    return { added: !existing };
  }

  async removeMember(org: OrgContext, categoryId: string, userId: string) {
    await this.find(org.organizationId, categoryId);
    assertManagesCategory(org, categoryId);
    const [existing] = await this.db
      .select()
      .from(categoryMembers)
      .where(
        and(
          eq(categoryMembers.categoryId, categoryId),
          eq(categoryMembers.userId, userId),
        ),
      );
    if (!existing) throw new NotFoundException('Not a member of this category');
    if (existing.isLead && !seesAllPatients(org)) {
      throw new ForbiddenException({
        message:
          'Seuls le titulaire et les administrateurs retirent un responsable.',
        code: 'not_clinic_admin',
      });
    }
    await this.db
      .delete(categoryMembers)
      .where(
        and(
          eq(categoryMembers.categoryId, categoryId),
          eq(categoryMembers.userId, userId),
        ),
      );
  }

  async validIds(organizationId: string, ids: string[]) {
    const unique = [...new Set(ids)];
    if (!unique.length) return unique;
    const rows = await this.db
      .select({ id: categories.id })
      .from(categories)
      .where(
        and(
          eq(categories.organizationId, organizationId),
          inArray(categories.id, unique),
        ),
      );
    if (rows.length !== unique.length)
      throw new NotFoundException('Category not found');
    return unique;
  }

  private async find(organizationId: string, id: string) {
    const [row] = await this.db
      .select()
      .from(categories)
      .where(
        and(
          eq(categories.id, id),
          eq(categories.organizationId, organizationId),
        ),
      );
    if (!row) throw new NotFoundException('Category not found');
    return row;
  }
}
