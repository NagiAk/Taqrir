import type { OrgContext } from '../common/types.js';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  and,
  asc,
  desc,
  eq,
  inArray,
  isNotNull,
  isNull,
  sql,
} from 'drizzle-orm';
import { v7 as uuidv7 } from 'uuid';
import { CryptoService, normalizeForSearch } from '../crypto/crypto.service.js';
import { DB, type Db } from '../db/db.module.js';
import {
  categories,
  consents,
  patientCategories,
  patientGuardians,
  patients,
} from '../db/schema.js';
import { patientVisible } from '../categories/access.js';
import { seesAllPatients } from '../common/types.js';
import {
  CONSENT_TYPES,
  type ConsentType,
  type CreatePatientInput,
  type GrantConsentInput,
  type GuardianInput,
  type ListPatientsQuery,
  type UpdatePatientInput,
} from './patients.schemas.js';

type PatientRow = typeof patients.$inferSelect;
type ConsentStatus = Record<ConsentType, boolean>;

/** Age of legal majority in Morocco: below it, consent must come from a parent or guardian. */
export const MAJORITY_AGE = 18;

export function ageFrom(
  birthDate: string | null,
  today = new Date(),
): number | null {
  if (!birthDate) return null;
  const [y, m, d] = birthDate.split('-').map(Number);
  let age = today.getUTCFullYear() - y;
  const beforeBirthday =
    today.getUTCMonth() + 1 < m ||
    (today.getUTCMonth() + 1 === m && today.getUTCDate() < d);
  if (beforeBirthday) age -= 1;
  return age;
}

@Injectable()
export class PatientsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly crypto: CryptoService,
  ) {}

  /**
   * Names are encrypted, so filtering happens here after decryption. A clinic has
   * hundreds to a few thousand patients, which is fine to scan in memory.
   */
  async list(org: OrgContext, query: ListPatientsQuery) {
    const { organizationId } = org;
    const rows = await this.db
      .select()
      .from(patients)
      .where(
        and(
          eq(patients.organizationId, organizationId),
          query.archived === 'true'
            ? isNotNull(patients.archivedAt)
            : isNull(patients.archivedAt),
          patientVisible(org, patients.id),
          query.categoryId === 'none'
            ? sql`not exists (select 1 from ${patientCategories} where ${patientCategories.patientId} = ${patients.id})`
            : query.categoryId
              ? sql`exists (select 1 from ${patientCategories} where ${patientCategories.patientId} = ${patients.id} and ${patientCategories.categoryId} = ${query.categoryId})`
              : undefined,
        ),
      );

    // Notes and e-mail are not in the list: don't spend time decrypting them for every patient.
    let list = rows.map((r) =>
      this.toPatient({ ...r, notesEnc: null, emailEnc: null }),
    );
    if (query.search) {
      const needle = normalizeForSearch(query.search);
      const digits = query.search.replace(/\D/g, '');
      list = list.filter((p) => {
        const names = normalizeForSearch(
          `${p.firstName} ${p.lastName} ${p.firstName}`,
        );
        const phoneMatch =
          digits.length >= 4 &&
          (p.phone ?? '').replace(/\D/g, '').includes(digits);
        return names.includes(needle) || phoneMatch;
      });
    }
    list.sort(
      (a, b) =>
        a.lastName.localeCompare(b.lastName, 'fr', { sensitivity: 'base' }) ||
        a.firstName.localeCompare(b.firstName, 'fr', { sensitivity: 'base' }),
    );

    const ids = list.map((p) => p.id);
    const [statuses, cats] = await Promise.all([
      this.consentStatuses(ids),
      this.categoriesFor(ids),
    ]);
    return list.map(({ notes: _notes, email: _email, ...p }) => ({
      ...p,
      consents: statuses.get(p.id)!,
      categories: cats.get(p.id) ?? [],
    }));
  }

  async get(org: OrgContext, id: string) {
    const row = await this.findRow(org, id);
    const [guardianRows, consentRows] = await Promise.all([
      this.db
        .select()
        .from(patientGuardians)
        .where(eq(patientGuardians.patientId, id)),
      this.db
        .select()
        .from(consents)
        .where(eq(consents.patientId, id))
        .orderBy(desc(consents.grantedAt)),
    ]);
    const [statuses, cats] = await Promise.all([
      this.consentStatuses([id]),
      this.categoriesFor([id]),
    ]);
    return {
      ...this.toPatient(row),
      consents: statuses.get(id)!,
      categories: cats.get(id) ?? [],
      guardians: guardianRows.map((g) => ({
        id: g.id,
        relationship: g.relationship,
        fullName: this.crypto.decrypt(g.fullNameEnc),
        phone: this.crypto.decryptNullable(g.phoneEnc),
      })),
      consentHistory: consentRows.map((c) => ({
        id: c.id,
        type: c.type,
        grantedBy: c.grantedBy,
        guardianId: c.guardianId,
        method: c.method,
        recordedById: c.recordedById,
        grantedAt: c.grantedAt,
        revokedAt: c.revokedAt,
      })),
    };
  }

  async create(org: OrgContext, userId: string, input: CreatePatientInput) {
    const { organizationId } = org;
    const categoryIds = await this.creationCategories(org, input.categoryIds);
    const id = uuidv7();
    await this.db.transaction(async (tx) => {
      await tx.insert(patients).values({
        id,
        organizationId,
        createdById: userId,
        ...this.encryptFields(input),
        firstNameEnc: this.crypto.encrypt(input.firstName),
        lastNameEnc: this.crypto.encrypt(input.lastName),
        lastNameBidx: this.crypto.blindIndex(input.lastName),
      });
      for (const guardian of input.guardians ?? []) {
        await tx
          .insert(patientGuardians)
          .values(this.guardianValues(id, guardian));
      }
      if (categoryIds.length)
        await tx
          .insert(patientCategories)
          .values(
            categoryIds.map((categoryId) => ({ patientId: id, categoryId })),
          );
    });
    return this.get(org, id);
  }

  async update(org: OrgContext, id: string, input: UpdatePatientInput) {
    await this.findRow(org, id);
    const values = {
      ...this.encryptFields(input),
      ...(input.firstName !== undefined
        ? { firstNameEnc: this.crypto.encrypt(input.firstName) }
        : {}),
      ...(input.lastName !== undefined
        ? {
            lastNameEnc: this.crypto.encrypt(input.lastName),
            lastNameBidx: this.crypto.blindIndex(input.lastName),
          }
        : {}),
    };
    if (Object.keys(values).length)
      await this.db.update(patients).set(values).where(eq(patients.id, id));
    return this.get(org, id);
  }

  async setArchived(org: OrgContext, id: string, archived: boolean) {
    await this.findRow(org, id);
    await this.db
      .update(patients)
      .set({ archivedAt: archived ? new Date() : null })
      .where(eq(patients.id, id));
    return this.get(org, id);
  }

  async addGuardian(org: OrgContext, patientId: string, input: GuardianInput) {
    await this.findRow(org, patientId);
    await this.db
      .insert(patientGuardians)
      .values(this.guardianValues(patientId, input));
    return this.get(org, patientId);
  }

  async removeGuardian(org: OrgContext, patientId: string, guardianId: string) {
    await this.findRow(org, patientId);
    const [guardian] = await this.db
      .select({ id: patientGuardians.id })
      .from(patientGuardians)
      .where(
        and(
          eq(patientGuardians.id, guardianId),
          eq(patientGuardians.patientId, patientId),
        ),
      );
    if (!guardian) throw new NotFoundException('Guardian not found');

    const [usedBy] = await this.db
      .select({ id: consents.id })
      .from(consents)
      .where(eq(consents.guardianId, guardianId))
      .limit(1);
    if (usedBy) {
      // Consent records must keep pointing at who gave them.
      throw new ConflictException(
        'Ce parent ou tuteur a donné un consentement : il ne peut pas être supprimé.',
      );
    }
    await this.db
      .delete(patientGuardians)
      .where(eq(patientGuardians.id, guardianId));
    return this.get(org, patientId);
  }

  async grantConsent(
    org: OrgContext,
    userId: string,
    patientId: string,
    input: GrantConsentInput,
  ) {
    const row = await this.findRow(org, patientId);
    const patient = this.toPatient(row);

    if (
      input.grantedBy === 'patient' &&
      patient.age !== null &&
      patient.age < MAJORITY_AGE
    ) {
      throw new BadRequestException(
        'Patient mineur : le consentement doit être donné par un parent ou tuteur.',
      );
    }
    if (input.grantedBy === 'guardian') {
      const [guardian] = await this.db
        .select({ id: patientGuardians.id })
        .from(patientGuardians)
        .where(
          and(
            eq(patientGuardians.id, input.guardianId!),
            eq(patientGuardians.patientId, patientId),
          ),
        );
      if (!guardian)
        throw new BadRequestException(
          'Ce parent ou tuteur n’est pas rattaché à ce patient.',
        );
    }

    const [active] = await this.db
      .select({ id: consents.id })
      .from(consents)
      .where(
        and(
          eq(consents.patientId, patientId),
          eq(consents.type, input.type),
          isNull(consents.revokedAt),
        ),
      );
    if (active)
      throw new ConflictException('Ce consentement est déjà recueilli.');

    const id = uuidv7();
    await this.db.insert(consents).values({
      id,
      patientId,
      type: input.type,
      grantedBy: input.grantedBy,
      guardianId: input.grantedBy === 'guardian' ? input.guardianId! : null,
      method: input.method,
      recordedById: userId,
      grantedAt: new Date(),
    });
    return { consentId: id, patient: await this.get(org, patientId) };
  }

  async revokeConsent(org: OrgContext, patientId: string, consentId: string) {
    await this.findRow(org, patientId);
    const [consent] = await this.db
      .select({ id: consents.id, revokedAt: consents.revokedAt })
      .from(consents)
      .where(
        and(eq(consents.id, consentId), eq(consents.patientId, patientId)),
      );
    if (!consent) throw new NotFoundException('Consent not found');
    if (!consent.revokedAt) {
      await this.db
        .update(consents)
        .set({ revokedAt: new Date() })
        .where(eq(consents.id, consentId));
    }
    return this.get(org, patientId);
  }

  async consentStatuses(
    patientIds: string[],
  ): Promise<Map<string, ConsentStatus>> {
    const empty = (): ConsentStatus =>
      Object.fromEntries(CONSENT_TYPES.map((t) => [t, false])) as ConsentStatus;
    const map = new Map(patientIds.map((id) => [id, empty()]));
    if (!patientIds.length) return map;
    const rows = await this.db
      .select({ patientId: consents.patientId, type: consents.type })
      .from(consents)
      .where(
        and(
          inArray(consents.patientId, patientIds),
          isNull(consents.revokedAt),
        ),
      );
    for (const r of rows) map.get(r.patientId)![r.type] = true;
    return map;
  }

  /**
   * Replaces a patient's categories. Owners and admins set any; a category lead only adds or
   * removes the categories they lead, and can't leave a patient without any (that would open
   * the file to the whole clinic).
   */
  async setCategories(org: OrgContext, id: string, categoryIds: string[]) {
    await this.findRow(org, id);
    const wanted = await this.clinicCategories(org.organizationId, categoryIds);
    const current = (
      await this.db
        .select({ id: patientCategories.categoryId })
        .from(patientCategories)
        .where(eq(patientCategories.patientId, id))
    ).map((r) => r.id);
    const added = wanted.filter((c) => !current.includes(c));
    const removed = current.filter((c) => !wanted.includes(c));
    if (!seesAllPatients(org)) {
      const outside = [...added, ...removed].filter(
        (c) => !org.leadCategoryIds.includes(c),
      );
      if (outside.length) {
        throw new ForbiddenException({
          message:
            'Vous ne pouvez modifier que les catégories dont vous êtes responsable.',
          code: 'not_category_lead',
        });
      }
      if (current.length && !wanted.length) {
        throw new ConflictException({
          message:
            'Un dossier ne peut pas rester sans catégorie : il serait visible par tout le cabinet.',
          code: 'patient_needs_category',
        });
      }
    }
    await this.db.transaction(async (tx) => {
      if (removed.length)
        await tx
          .delete(patientCategories)
          .where(
            and(
              eq(patientCategories.patientId, id),
              inArray(patientCategories.categoryId, removed),
            ),
          );
      if (added.length)
        await tx
          .insert(patientCategories)
          .values(added.map((categoryId) => ({ patientId: id, categoryId })));
    });
    // A lead who took off their own category may no longer see the file.
    const patient = await this.get(org, id).catch((err: unknown) => {
      if (err instanceof NotFoundException) return null;
      throw err;
    });
    return { added, removed, patient };
  }

  private async categoriesFor(patientIds: string[]) {
    const map = new Map<string, { id: string; name: string }[]>();
    if (!patientIds.length) return map;
    const rows = await this.db
      .select({
        patientId: patientCategories.patientId,
        id: categories.id,
        name: categories.name,
      })
      .from(patientCategories)
      .innerJoin(categories, eq(categories.id, patientCategories.categoryId))
      .where(inArray(patientCategories.patientId, patientIds))
      .orderBy(asc(categories.name));
    for (const r of rows)
      map.set(r.patientId, [
        ...(map.get(r.patientId) ?? []),
        { id: r.id, name: r.name },
      ]);
    return map;
  }

  private async creationCategories(org: OrgContext, requested?: string[]) {
    if (requested === undefined)
      return seesAllPatients(org) ? [] : org.categoryIds;
    const ids = await this.clinicCategories(org.organizationId, requested);
    if (!seesAllPatients(org)) {
      if (ids.some((c) => !org.categoryIds.includes(c))) {
        throw new ForbiddenException({
          message:
            'Vous ne pouvez classer un patient que dans vos propres catégories.',
          code: 'not_in_category',
        });
      }
      if (!ids.length && org.categoryIds.length) {
        throw new ConflictException({
          message: 'Choisissez au moins une de vos catégories.',
          code: 'patient_needs_category',
        });
      }
    }
    return ids;
  }

  private async clinicCategories(organizationId: string, ids: string[]) {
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
      throw new BadRequestException({
        message: 'Catégorie inconnue.',
        code: 'unknown_category',
      });
    return unique;
  }

  private async findRow(org: OrgContext, id: string): Promise<PatientRow> {
    const { organizationId } = org;
    const [row] = await this.db
      .select()
      .from(patients)
      .where(
        and(
          eq(patients.id, id),
          eq(patients.organizationId, organizationId),
          patientVisible(org, patients.id),
        ),
      );
    // Same answer whether the patient doesn't exist, belongs to another clinic or to a category the user isn't in.
    if (!row) throw new NotFoundException('Patient not found');
    return row;
  }

  private toPatient(row: PatientRow) {
    const birthDate = this.crypto.decryptNullable(row.birthDateEnc);
    return {
      id: row.id,
      firstName: this.crypto.decrypt(row.firstNameEnc),
      lastName: this.crypto.decrypt(row.lastNameEnc),
      birthDate,
      age: ageFrom(birthDate),
      sex: row.sex,
      phone: this.crypto.decryptNullable(row.phoneEnc),
      email: this.crypto.decryptNullable(row.emailEnc),
      notes: this.crypto.decryptNullable(row.notesEnc),
      preferredLanguage: row.preferredLanguage,
      archived: row.archivedAt !== null,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }

  private encryptFields(input: UpdatePatientInput) {
    const out: Partial<typeof patients.$inferInsert> = {};
    if (input.birthDate !== undefined)
      out.birthDateEnc = this.crypto.encryptNullable(input.birthDate);
    if (input.phone !== undefined)
      out.phoneEnc = this.crypto.encryptNullable(input.phone);
    if (input.email !== undefined)
      out.emailEnc = this.crypto.encryptNullable(input.email);
    if (input.notes !== undefined)
      out.notesEnc = this.crypto.encryptNullable(input.notes);
    if (input.sex !== undefined) out.sex = input.sex;
    if (input.preferredLanguage !== undefined)
      out.preferredLanguage = input.preferredLanguage;
    return out;
  }

  private guardianValues(patientId: string, g: GuardianInput) {
    return {
      patientId,
      relationship: g.relationship,
      fullNameEnc: this.crypto.encrypt(g.fullName),
      phoneEnc: this.crypto.encryptNullable(g.phone),
    };
  }
}
