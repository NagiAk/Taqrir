import { and, desc, eq, isNull } from 'drizzle-orm';
import { v7 as uuidv7 } from 'uuid';
import type { Db } from '../db/db.module.js';
import { templateVersions, templates } from '../db/schema.js';
import { BUILTIN_TEMPLATES } from './builtin.js';
import { templateDefinitionSchema } from './template-definition.js';

/** JSON with sorted keys: MySQL reorders JSON object keys, so plain stringify can't compare. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : 1));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

/**
 * Makes the database match BUILTIN_TEMPLATES. Creates missing templates and publishes a
 * new version only when a definition changed. Safe to run on every start.
 */
export async function syncBuiltinTemplates(db: Db): Promise<string[]> {
  const changes: string[] = [];
  for (const builtin of BUILTIN_TEMPLATES) {
    const definition = templateDefinitionSchema.parse(builtin.definition);

    await db.transaction(async (tx) => {
      const [existing] = await tx
        .select({ id: templates.id })
        .from(templates)
        .where(
          and(
            isNull(templates.organizationId),
            eq(templates.slug, builtin.slug),
          ),
        )
        .for('update');

      let templateId = existing?.id;
      if (!templateId) {
        templateId = uuidv7();
        await tx.insert(templates).values({
          id: templateId,
          organizationId: null,
          profession: builtin.profession,
          slug: builtin.slug,
          title: builtin.title,
          description: builtin.description,
          status: 'published',
        });
      } else {
        await tx
          .update(templates)
          .set({
            title: builtin.title,
            description: builtin.description,
            profession: builtin.profession,
            status: 'published',
          })
          .where(eq(templates.id, templateId));
      }

      const [latest] = await tx
        .select({
          version: templateVersions.version,
          definition: templateVersions.definition,
        })
        .from(templateVersions)
        .where(eq(templateVersions.templateId, templateId))
        .orderBy(desc(templateVersions.version))
        .limit(1);

      if (
        !latest ||
        canonicalJson(latest.definition) !== canonicalJson(definition)
      ) {
        const version = (latest?.version ?? 0) + 1;
        await tx
          .insert(templateVersions)
          .values({ templateId, version, definition, publishedAt: new Date() });
        changes.push(`${builtin.slug} v${version}`);
      }
    });
  }
  return changes;
}
