import {
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, desc, eq, inArray, isNull, like, or, sql } from 'drizzle-orm';
import { v7 as uuidv7 } from 'uuid';
import type { OrgContext } from '../common/types.js';
import { DB, type Db } from '../db/db.module.js';
import { libraryTemplates, organizations, users } from '../db/schema.js';
import { countFields } from './template-definition.js';
import type {
  ListLibraryQuery,
  PublishTemplateInput,
} from './templates.schemas.js';
import { TemplatesService } from './templates.service.js';

type Entry = typeof libraryTemplates.$inferSelect;

/**
 * The shared library: practitioners publish a clinic template (a frozen copy of its questions)
 * and others copy it into their own clinic. Templates hold questions, never patient data; the
 * author confirms it when publishing, and the platform can take an entry down.
 */
@Injectable()
export class LibraryService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly templates: TemplatesService,
  ) {}

  async publish(
    org: OrgContext,
    userId: string,
    templateId: string,
    input: PublishTemplateInput,
  ) {
    if (org.demo)
      throw new ForbiddenException(
        'La bibliothèque ne reçoit pas de modèles depuis la démo.',
      );
    const row = await this.templates.editableRow(org, templateId);
    const current = await this.templates.get(org, templateId);
    const [existing] = await this.db
      .select()
      .from(libraryTemplates)
      .where(eq(libraryTemplates.templateId, row.id));
    if (existing?.removedAt) {
      throw new ForbiddenException({
        message:
          'Ce modèle a été retiré de la bibliothèque par l’équipe Taqrir.',
        code: 'library_removed',
      });
    }
    const [author] = await this.db
      .select({
        firstName: users.firstName,
        lastName: users.lastName,
        title: users.professionalTitle,
      })
      .from(users)
      .where(eq(users.id, userId));
    const [clinic] = await this.db
      .select({ city: organizations.city })
      .from(organizations)
      .where(eq(organizations.id, org.organizationId));

    const values = {
      title: input.title,
      description: input.description ?? null,
      profession: current.profession,
      reportLanguage: current.reportLanguage,
      definition: current.definition,
      sourceVersion: current.version,
      publishedById: userId,
      authorName: input.showAuthor
        ? `${author.firstName} ${author.lastName}`
        : null,
      authorTitle: input.showAuthor ? author.title : null,
      authorCity: input.showAuthor ? clinic.city : null,
      basedOnId: row.copiedFromLibraryId,
      withdrawnAt: null,
    };
    if (existing) {
      await this.db
        .update(libraryTemplates)
        .set(values)
        .where(eq(libraryTemplates.id, existing.id));
    } else {
      await this.db.insert(libraryTemplates).values({
        id: uuidv7(),
        templateId: row.id,
        organizationId: org.organizationId,
        publishedAt: new Date(),
        ...values,
      });
    }
    return this.status(org, templateId);
  }

  async withdraw(org: OrgContext, templateId: string) {
    const row = await this.templates.editableRow(org, templateId);
    await this.db
      .update(libraryTemplates)
      .set({ withdrawnAt: new Date() })
      .where(
        and(
          eq(libraryTemplates.templateId, row.id),
          isNull(libraryTemplates.withdrawnAt),
        ),
      );
    return this.status(org, templateId);
  }

  async status(org: OrgContext, templateId: string) {
    const current = await this.templates.get(org, templateId);
    const [e] = await this.db
      .select()
      .from(libraryTemplates)
      .where(eq(libraryTemplates.templateId, current.id));
    if (!e) return null;
    return {
      id: e.id,
      title: e.title,
      description: e.description,
      showAuthor: e.authorName !== null,
      publishedAt: e.publishedAt,
      updatedAt: e.updatedAt,
      sourceVersion: e.sourceVersion,
      upToDate: e.sourceVersion === current.version,
      copyCount: e.copyCount,
      live: !e.withdrawnAt && !e.removedAt,
      removedReason: e.removedAt ? e.removedReason : null,
    };
  }

  async list(org: OrgContext, q: ListLibraryQuery) {
    const needle = q.search ? `%${q.search.replace(/[%_\\]/g, '\\$&')}%` : null;
    const rows = await this.db
      .select()
      .from(libraryTemplates)
      .where(
        and(
          this.live(),
          q.profession
            ? eq(libraryTemplates.profession, q.profession)
            : undefined,
          needle
            ? or(
                like(libraryTemplates.title, needle),
                like(libraryTemplates.description, needle),
              )
            : undefined,
        ),
      )
      .orderBy(
        ...(q.sort === 'recent'
          ? [desc(libraryTemplates.updatedAt)]
          : [
              desc(libraryTemplates.copyCount),
              desc(libraryTemplates.updatedAt),
            ]),
      )
      .limit(100);
    const basedOn = await this.titles(rows.map((r) => r.basedOnId));
    return rows.map((r) => this.summary(org, r, basedOn));
  }

  async get(org: OrgContext, id: string) {
    const e = await this.findLive(id);
    const basedOn = await this.titles([e.basedOnId]);
    return { ...this.summary(org, e, basedOn), definition: e.definition };
  }

  async copy(org: OrgContext, userId: string, id: string) {
    const e = await this.findLive(id);
    const created = await this.templates.createFromLibrary(org, userId, {
      libraryId: e.id,
      title: e.title,
      description: e.description,
      profession: e.profession,
      reportLanguage: e.reportLanguage,
      definition: e.definition,
    });
    // The author's own clinic copying it doesn't count.
    if (e.organizationId !== org.organizationId) {
      await this.db
        .update(libraryTemplates)
        .set({ copyCount: sql`${libraryTemplates.copyCount} + 1` })
        .where(eq(libraryTemplates.id, e.id));
    }
    return created;
  }

  async remove(userId: string, id: string, reason: string) {
    const [me] = await this.db
      .select({ admin: users.isPlatformAdmin })
      .from(users)
      .where(eq(users.id, userId));
    if (!me?.admin) throw new ForbiddenException('Réservé à l’équipe Taqrir.');
    const e = await this.findLive(id);
    await this.db
      .update(libraryTemplates)
      .set({ removedAt: new Date(), removedReason: reason })
      .where(eq(libraryTemplates.id, e.id));
    return { id: e.id, organizationId: e.organizationId };
  }

  private live() {
    return and(
      isNull(libraryTemplates.withdrawnAt),
      isNull(libraryTemplates.removedAt),
    );
  }

  private async findLive(id: string): Promise<Entry> {
    const [e] = await this.db
      .select()
      .from(libraryTemplates)
      .where(and(eq(libraryTemplates.id, id), this.live()));
    if (!e)
      throw new NotFoundException('Ce modèle n’est plus dans la bibliothèque.');
    return e;
  }

  private async titles(ids: (string | null)[]) {
    const wanted = [...new Set(ids.filter((x): x is string => !!x))];
    if (!wanted.length) return new Map<string, string>();
    const rows = await this.db
      .select({ id: libraryTemplates.id, title: libraryTemplates.title })
      .from(libraryTemplates)
      .where(and(inArray(libraryTemplates.id, wanted), this.live()));
    return new Map(rows.map((r) => [r.id, r.title]));
  }

  private summary(org: OrgContext, e: Entry, basedOn: Map<string, string>) {
    return {
      id: e.id,
      title: e.title,
      description: e.description,
      profession: e.profession,
      reportLanguage: e.reportLanguage,
      author: e.authorName
        ? { name: e.authorName, title: e.authorTitle, city: e.authorCity }
        : null,
      basedOn:
        e.basedOnId && basedOn.has(e.basedOnId)
          ? { id: e.basedOnId, title: basedOn.get(e.basedOnId)! }
          : null,
      sectionCount: e.definition.sections.length,
      fieldCount: countFields(e.definition),
      copyCount: e.copyCount,
      publishedAt: e.publishedAt,
      updatedAt: e.updatedAt,
      mine: e.organizationId === org.organizationId,
    };
  }
}
