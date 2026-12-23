import type { OrgContext } from '../common/types.js';
import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, asc, desc, eq, inArray, isNull, max, ne, or } from 'drizzle-orm';
import { randomBytes } from 'node:crypto';
import { v7 as uuidv7 } from 'uuid';
import { DB, type Db } from '../db/db.module.js';
import {
  categories,
  libraryTemplates,
  templateVersions,
  templates,
  type Profession,
  type TemplateDefinition,
} from '../db/schema.js';
import {
  assertManagesCategory,
  canManageCategory,
} from '../categories/access.js';
import { seesAllPatients } from '../common/types.js';
import { countFields } from './template-definition.js';
import { canonicalJson } from './sync-builtin.js';
import type {
  CreateTemplateInput,
  UpdateTemplateInput,
} from './templates.schemas.js';

export const BLANK_DEFINITION: TemplateDefinition = {
  sections: [
    {
      key: 'notes',
      title: { fr: 'Observations', ar: 'ملاحظات' },
      fields: [
        {
          key: 'observations',
          type: 'long_text',
          label: { fr: 'Observations', ar: 'ملاحظات' },
        },
      ],
    },
  ],
  report: { sections: ['notes'] },
};

type TemplateRow = typeof templates.$inferSelect;
type LatestVersion = {
  id: string;
  version: number;
  definition: TemplateDefinition;
};

function slugify(title: string): string {
  const base = title
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 90);
  return `${base || 'modele'}-${randomBytes(3).toString('hex')}`;
}

@Injectable()
export class TemplatesService {
  constructor(@Inject(DB) private readonly db: Db) {}

  async list(org: OrgContext, profession?: Profession) {
    const rows = await this.db
      .select()
      .from(templates)
      .where(
        and(
          this.visible(org),
          ne(templates.status, 'archived'),
          profession ? eq(templates.profession, profession) : undefined,
        ),
      )
      .orderBy(asc(templates.organizationId), asc(templates.title));

    const latest = await this.latestVersions(rows.map((r) => r.id));
    return rows
      .filter((r) => latest.has(r.id))
      .map((r) => this.summary(r, latest.get(r.id)!));
  }

  async get(org: OrgContext, id: string) {
    const row = await this.findVisible(org, id);
    const latest = (await this.latestVersions([row.id])).get(row.id);
    if (!latest) throw new NotFoundException('Template not found');
    return {
      ...this.summary(row, latest),
      versionId: latest.id,
      definition: latest.definition,
    };
  }

  async create(org: OrgContext, userId: string, input: CreateTemplateInput) {
    const { organizationId } = org;
    const categoryId = input.categoryId ?? null;
    if (categoryId) await this.assertCategory(org, categoryId);
    const templateId = uuidv7();
    await this.db.transaction(async (tx) => {
      await tx.insert(templates).values({
        id: templateId,
        organizationId,
        profession: input.profession,
        slug: slugify(input.title),
        title: input.title,
        description: input.description ?? null,
        reportLanguage: input.reportLanguage ?? 'fr',
        status: 'published',
        categoryId,
        createdById: userId,
      });
      await tx.insert(templateVersions).values({
        templateId,
        version: 1,
        definition: input.definition ?? BLANK_DEFINITION,
        publishedAt: new Date(),
        createdById: userId,
      });
    });
    return this.get(org, templateId);
  }

  async duplicate(org: OrgContext, userId: string, id: string, title?: string) {
    const { organizationId } = org;
    const source = await this.get(org, id);
    const newTitle = title ?? `${source.title} (copie)`;
    const templateId = uuidv7();

    await this.db.transaction(async (tx) => {
      await tx.insert(templates).values({
        id: templateId,
        organizationId,
        profession: source.profession,
        slug: slugify(newTitle),
        title: newTitle,
        description: source.description,
        reportLanguage: source.reportLanguage,
        status: 'published',
        createdById: userId,
      });
      await tx.insert(templateVersions).values({
        templateId,
        version: 1,
        definition: source.definition,
        publishedAt: new Date(),
        createdById: userId,
      });
    });
    return this.get(org, templateId);
  }

  async createFromLibrary(
    org: OrgContext,
    userId: string,
    source: {
      libraryId: string;
      title: string;
      description: string | null;
      profession: Profession;
      reportLanguage: TemplateRow['reportLanguage'];
      definition: TemplateDefinition;
    },
  ) {
    const templateId = uuidv7();
    await this.db.transaction(async (tx) => {
      await tx.insert(templates).values({
        id: templateId,
        organizationId: org.organizationId,
        profession: source.profession,
        slug: slugify(source.title),
        title: source.title,
        description: source.description,
        reportLanguage: source.reportLanguage,
        status: 'published',
        createdById: userId,
        copiedFromLibraryId: source.libraryId,
      });
      await tx.insert(templateVersions).values({
        templateId,
        version: 1,
        definition: source.definition,
        publishedAt: new Date(),
        createdById: userId,
      });
    });
    return this.get(org, templateId);
  }

  editableRow(org: OrgContext, id: string) {
    return this.findEditable(org, id);
  }

  async update(
    org: OrgContext,
    userId: string,
    id: string,
    input: UpdateTemplateInput,
  ) {
    const row = await this.findEditable(org, id);
    if (input.categoryId !== undefined && input.categoryId !== row.categoryId) {
      if (input.categoryId === null && !seesAllPatients(org)) {
        throw new ForbiddenException({
          message:
            'Seuls le titulaire et les administrateurs rendent un modèle commun au cabinet.',
          code: 'not_clinic_admin',
        });
      }
      if (input.categoryId) await this.assertCategory(org, input.categoryId);
    }

    await this.db.transaction(async (tx) => {
      if (input.baseVersion !== undefined) {
        // Lock the newest version row so two saves from the same base can't both pass.
        const [current] = await tx
          .select({ version: templateVersions.version })
          .from(templateVersions)
          .where(eq(templateVersions.templateId, row.id))
          .orderBy(desc(templateVersions.version))
          .limit(1)
          .for('update');
        if (current && current.version !== input.baseVersion) {
          throw new ConflictException({
            message: `Ce modèle a été modifié entre-temps (version ${current.version}). Rechargez la page pour repartir de la dernière version.`,
            code: 'version_conflict',
          });
        }
      }
      const meta = {
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(input.description !== undefined
          ? { description: input.description }
          : {}),
        ...(input.categoryId !== undefined
          ? { categoryId: input.categoryId }
          : {}),
      };
      if (Object.keys(meta).length)
        await tx.update(templates).set(meta).where(eq(templates.id, row.id));

      if (input.definition) {
        const [latest] = await tx
          .select({
            version: templateVersions.version,
            definition: templateVersions.definition,
          })
          .from(templateVersions)
          .where(eq(templateVersions.templateId, row.id))
          .orderBy(desc(templateVersions.version))
          .limit(1)
          .for('update');
        if (
          !latest ||
          canonicalJson(latest.definition) !== canonicalJson(input.definition)
        ) {
          await tx.insert(templateVersions).values({
            templateId: row.id,
            version: (latest?.version ?? 0) + 1,
            definition: input.definition,
            publishedAt: new Date(),
            createdById: userId,
          });
        }
      }
    });
    return this.get(org, row.id);
  }

  async archive(org: OrgContext, id: string): Promise<void> {
    const row = await this.findEditable(org, id);
    await this.db
      .update(templates)
      .set({ status: 'archived' })
      .where(eq(templates.id, row.id));
    await this.db
      .update(libraryTemplates)
      .set({ withdrawnAt: new Date() })
      .where(
        and(
          eq(libraryTemplates.templateId, row.id),
          isNull(libraryTemplates.withdrawnAt),
        ),
      );
  }

  private visible(org: OrgContext) {
    const own = eq(templates.organizationId, org.organizationId);
    if (seesAllPatients(org)) return or(isNull(templates.organizationId), own);
    const scope = org.categoryIds.length
      ? or(
          isNull(templates.categoryId),
          inArray(templates.categoryId, org.categoryIds),
        )
      : isNull(templates.categoryId);
    return or(isNull(templates.organizationId), and(own, scope));
  }

  private async assertCategory(org: OrgContext, categoryId: string) {
    const [cat] = await this.db
      .select({ id: categories.id })
      .from(categories)
      .where(
        and(
          eq(categories.id, categoryId),
          eq(categories.organizationId, org.organizationId),
        ),
      );
    if (!cat)
      throw new NotFoundException({
        message: 'Catégorie inconnue.',
        code: 'unknown_category',
      });
    assertManagesCategory(org, categoryId);
  }

  private async findVisible(org: OrgContext, id: string): Promise<TemplateRow> {
    const [row] = await this.db
      .select()
      .from(templates)
      .where(
        and(
          eq(templates.id, id),
          this.visible(org),
          ne(templates.status, 'archived'),
        ),
      );
    // Same 404 for "doesn't exist" and "belongs to another clinic": don't reveal either.
    if (!row) throw new NotFoundException('Template not found');
    return row;
  }

  private async findEditable(
    org: OrgContext,
    id: string,
  ): Promise<TemplateRow> {
    const row = await this.findVisible(org, id);
    if (row.organizationId === null) {
      throw new ForbiddenException(
        'Built-in templates cannot be modified. Duplicate it to customize.',
      );
    }
    if (row.categoryId && !canManageCategory(org, row.categoryId)) {
      throw new ForbiddenException({
        message:
          'Ce modèle appartient à une catégorie : seuls ses responsables le modifient.',
        code: 'not_category_lead',
      });
    }
    return row;
  }

  private async latestVersions(
    templateIds: string[],
  ): Promise<Map<string, LatestVersion>> {
    const map = new Map<string, LatestVersion>();
    if (!templateIds.length) return map;
    const newest = this.db
      .select({
        templateId: templateVersions.templateId,
        version: max(templateVersions.version).as('newest_version'),
      })
      .from(templateVersions)
      .where(inArray(templateVersions.templateId, templateIds))
      .groupBy(templateVersions.templateId)
      .as('newest');
    const versions = await this.db
      .select({
        id: templateVersions.id,
        templateId: templateVersions.templateId,
        version: templateVersions.version,
        definition: templateVersions.definition,
      })
      .from(templateVersions)
      .innerJoin(
        newest,
        and(
          eq(newest.templateId, templateVersions.templateId),
          eq(newest.version, templateVersions.version),
        ),
      );
    for (const v of versions) map.set(v.templateId, v);
    return map;
  }

  private summary(row: TemplateRow, latest: LatestVersion) {
    return {
      id: row.id,
      title: row.title,
      description: row.description,
      profession: row.profession,
      reportLanguage: row.reportLanguage,
      builtin: row.organizationId === null,
      categoryId: row.categoryId,
      version: latest.version,
      sectionCount: latest.definition.sections.length,
      fieldCount: countFields(latest.definition),
      updatedAt: row.updatedAt,
    };
  }
}
