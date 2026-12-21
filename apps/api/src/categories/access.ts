import { ForbiddenException } from '@nestjs/common';
import { inArray, sql, type SQL } from 'drizzle-orm';
import type { AnyMySqlColumn } from 'drizzle-orm/mysql-core';
import { seesAllPatients, type OrgContext } from '../common/types.js';
import { patientCategories } from '../db/schema.js';

/**
 * Which patients the user may open, as a condition on a patient id column. A patient with no
 * category is visible to the whole clinic; one with categories, to their members (and to the
 * clinic's owners and admins). Undefined = no restriction.
 */
export function patientVisible(
  org: OrgContext,
  patientId: AnyMySqlColumn,
): SQL | undefined {
  if (seesAllPatients(org)) return undefined;
  const unassigned = sql`not exists (select 1 from ${patientCategories} where ${patientCategories.patientId} = ${patientId})`;
  if (!org.categoryIds.length) return unassigned;
  return sql`(${unassigned} or exists (select 1 from ${patientCategories} where ${patientCategories.patientId} = ${patientId} and ${inArray(patientCategories.categoryId, org.categoryIds)}))`;
}

export function canManageCategory(org: OrgContext, categoryId: string) {
  return seesAllPatients(org) || org.leadCategoryIds.includes(categoryId);
}

export function assertManagesCategory(org: OrgContext, categoryId: string) {
  if (!canManageCategory(org, categoryId)) {
    throw new ForbiddenException({
      message: 'Réservé aux responsables de cette catégorie.',
      code: 'not_category_lead',
    });
  }
}
