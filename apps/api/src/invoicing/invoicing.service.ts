import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  and,
  asc,
  desc,
  eq,
  gt,
  gte,
  inArray,
  isNull,
  lt,
  ne,
  or,
  sql,
  sum,
  type SQL,
} from 'drizzle-orm';
import { v7 as uuidv7 } from 'uuid';
import { CLINIC_TIME_ZONE } from '../appointments/reminder.js';
import { patientVisible } from '../categories/access.js';
import { toCsv } from '../common/csv.js';
import type { OrgContext } from '../common/types.js';
import { CryptoService } from '../crypto/crypto.service.js';
import {
  duplicatePayment,
  samePaymentSince,
} from '../common/duplicate-payment.js';
import { DB, type Db } from '../db/db.module.js';
import {
  appointments,
  billingActs,
  invoiceCounters,
  invoiceLines,
  invoicePayments,
  invoices,
  memberships,
  organizations,
  patients,
  users,
} from '../db/schema.js';
import { amountInWords } from './amount-words.js';
import type {
  CreateActInput,
  CreateInvoiceInput,
  ExportQuery,
  InsuranceInput,
  InvoiceLineInput,
  ListInvoicesQuery,
  PaymentInput,
  UpdateActInput,
  UpdateInvoiceInput,
} from './invoicing.schemas.js';

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];
type InvoiceRow = typeof invoices.$inferSelect;

export const localDay = (at: Date) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: CLINIC_TIME_ZONE }).format(at);

const pad = (n: number) => String(n).padStart(4, '0');

@Injectable()
export class InvoicingService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly crypto: CryptoService,
  ) {}

  listActs(org: OrgContext, includeArchived = false) {
    return this.db
      .select({
        id: billingActs.id,
        label: billingActs.label,
        code: billingActs.code,
        priceCents: billingActs.priceCents,
        appointmentKind: billingActs.appointmentKind,
        archived: sql<boolean>`${billingActs.archivedAt} is not null`.mapWith(
          Boolean,
        ),
      })
      .from(billingActs)
      .where(
        and(
          eq(billingActs.organizationId, org.organizationId),
          includeArchived ? undefined : isNull(billingActs.archivedAt),
        ),
      )
      .orderBy(asc(billingActs.label));
  }

  async createAct(org: OrgContext, input: CreateActInput) {
    const id = uuidv7();
    await this.db
      .insert(billingActs)
      .values({ id, organizationId: org.organizationId, ...input });
    return this.findAct(org, id);
  }

  async updateAct(org: OrgContext, id: string, input: UpdateActInput) {
    await this.findAct(org, id);
    const { archived, ...rest } = input;
    await this.db
      .update(billingActs)
      .set({
        ...rest,
        ...(archived !== undefined && {
          archivedAt: archived ? new Date() : null,
        }),
      })
      .where(eq(billingActs.id, id));
    return this.findAct(org, id);
  }

  private async findAct(org: OrgContext, id: string) {
    const acts = await this.listActs(org, true);
    const act = acts.find((a) => a.id === id);
    if (!act) throw new NotFoundException('Acte introuvable.');
    return act;
  }

  async insurance(org: OrgContext, patientId: string) {
    const p = await this.findPatient(org, patientId);
    return {
      scheme: p.insuranceScheme,
      insurerName: p.insurerName,
      number: this.crypto.decryptNullable(p.insuranceNumberEnc),
      insuredName: this.crypto.decryptNullable(p.insuredNameEnc),
    };
  }

  async setInsurance(
    org: OrgContext,
    patientId: string,
    input: InsuranceInput,
  ) {
    await this.findPatient(org, patientId);
    await this.db
      .update(patients)
      .set({
        ...(input.scheme !== undefined && { insuranceScheme: input.scheme }),
        ...(input.insurerName !== undefined && {
          insurerName: input.insurerName,
        }),
        ...(input.number !== undefined && {
          insuranceNumberEnc: this.crypto.encryptNullable(input.number),
        }),
        ...(input.insuredName !== undefined && {
          insuredNameEnc: this.crypto.encryptNullable(input.insuredName),
        }),
      })
      .where(eq(patients.id, patientId));
    return this.insurance(org, patientId);
  }

  async unbilled(org: OrgContext, patientId: string) {
    await this.findPatient(org, patientId);
    const since = new Date(Date.now() - 366 * 86_400_000);
    const rows = await this.db
      .select({
        id: appointments.id,
        startsAt: appointments.startsAt,
        kind: appointments.kind,
        practitionerId: appointments.practitionerId,
        practitionerFirstName: users.firstName,
        practitionerLastName: users.lastName,
      })
      .from(appointments)
      .innerJoin(users, eq(users.id, appointments.practitionerId))
      .where(
        and(
          eq(appointments.organizationId, org.organizationId),
          eq(appointments.patientId, patientId),
          eq(appointments.status, 'attended'),
          gte(appointments.startsAt, since),
          sql`not exists (select 1 from ${invoiceLines} join ${invoices} on ${invoices.id} = ${invoiceLines.invoiceId}
                where ${invoiceLines.appointmentId} = ${appointments.id} and ${invoices.status} <> 'cancelled')`,
        ),
      )
      .orderBy(asc(appointments.startsAt));
    const acts = await this.listActs(org);
    return rows.map((r) => {
      const act = acts.find((a) => a.appointmentKind === r.kind) ?? null;
      return {
        appointmentId: r.id,
        performedOn: localDay(r.startsAt),
        kind: r.kind,
        practitioner: {
          id: r.practitionerId,
          firstName: r.practitionerFirstName,
          lastName: r.practitionerLastName,
        },
        act,
      };
    });
  }

  async list(org: OrgContext, q: ListInvoicesQuery) {
    const paidSum = sql`(select coalesce(sum(${invoicePayments.amountCents}), 0) from ${invoicePayments}
      where ${invoicePayments.invoiceId} = ${invoices.id} and ${invoicePayments.cancelledAt} is null)`;
    const where = and(
      eq(invoices.organizationId, org.organizationId),
      patientVisible(org, invoices.patientId),
      q.patientId ? eq(invoices.patientId, q.patientId) : undefined,
      q.status === 'unpaid'
        ? and(
            eq(invoices.status, 'issued'),
            sql`${invoices.totalCents} > ${paidSum}`,
          )
        : q.status
          ? eq(invoices.status, q.status)
          : undefined,
      // Drafts have no issue date: they are listed by creation date.
      q.from
        ? gte(
            sql`coalesce(${invoices.issuedAt}, ${invoices.createdAt})`,
            new Date(`${q.from}T00:00:00Z`),
          )
        : undefined,
      q.to
        ? lt(
            sql`coalesce(${invoices.issuedAt}, ${invoices.createdAt})`,
            new Date(new Date(`${q.to}T00:00:00Z`).getTime() + 86_400_000),
          )
        : undefined,
    );
    const rows = await this.db
      .select({
        i: invoices,
        firstNameEnc: patients.firstNameEnc,
        lastNameEnc: patients.lastNameEnc,
      })
      .from(invoices)
      .leftJoin(patients, eq(patients.id, invoices.patientId))
      .where(where)
      .orderBy(desc(sql`coalesce(${invoices.issuedAt}, ${invoices.createdAt})`))
      .limit(500);
    const paid = await this.paidByInvoice(rows.map((r) => r.i.id));
    // The list stops at 500 invoices; the totals must not.
    const issued = and(where, eq(invoices.status, 'issued'));
    const [[charged], [received]] = await Promise.all([
      this.db
        .select({ cents: sum(invoices.totalCents) })
        .from(invoices)
        .where(issued),
      this.db
        .select({ cents: sum(invoicePayments.amountCents) })
        .from(invoicePayments)
        .innerJoin(invoices, eq(invoices.id, invoicePayments.invoiceId))
        .where(and(issued, isNull(invoicePayments.cancelledAt))),
    ]);
    const invoicedCents = Number(charged.cents ?? 0);
    const paidCents = Number(received.cents ?? 0);
    return {
      invoices: rows.map(({ i, firstNameEnc, lastNameEnc }) => {
        const paidCents = paid.get(i.id) ?? 0;
        return {
          id: i.id,
          number: i.number,
          status: i.status,
          issuedAt: i.issuedAt,
          createdAt: i.createdAt,
          patientId: i.patientId,
          patientName: this.patientName(i, firstNameEnc, lastNameEnc),
          payerName: this.crypto.decryptNullable(i.payerNameEnc),
          totalCents: i.totalCents,
          paidCents,
          balanceCents: i.status === 'issued' ? i.totalCents - paidCents : 0,
        };
      }),
      totals: {
        invoicedCents,
        paidCents,
        balanceCents: invoicedCents - paidCents,
      },
    };
  }

  async get(org: OrgContext, id: string) {
    const i = await this.find(org, id);
    const [lines, pays, [clinic], practitioner, patient] = await Promise.all([
      this.db
        .select()
        .from(invoiceLines)
        .where(eq(invoiceLines.invoiceId, id))
        .orderBy(asc(invoiceLines.position)),
      this.db
        .select()
        .from(invoicePayments)
        .where(eq(invoicePayments.invoiceId, id))
        .orderBy(asc(invoicePayments.createdAt)),
      this.db
        .select({
          name: organizations.name,
          address: organizations.address,
          city: organizations.city,
          phone: organizations.phone,
          email: organizations.email,
          ice: organizations.ice,
          taxId: organizations.taxId,
          professionalTaxId: organizations.professionalTaxId,
          invoiceNote: organizations.invoiceNote,
        })
        .from(organizations)
        .where(eq(organizations.id, org.organizationId)),
      i.practitionerId
        ? this.db
            .select({
              id: users.id,
              firstName: users.firstName,
              lastName: users.lastName,
              professionalTitle: users.professionalTitle,
              inpe: users.inpe,
            })
            .from(users)
            .where(eq(users.id, i.practitionerId))
            .then((r) => r[0] ?? null)
        : Promise.resolve(null),
      i.patientId
        ? this.db
            .select()
            .from(patients)
            .where(eq(patients.id, i.patientId))
            .then((r) => r[0] ?? null)
        : Promise.resolve(null),
    ]);
    const paidCents = pays
      .filter((p) => !p.cancelledAt)
      .reduce((s, p) => s + p.amountCents, 0);
    return {
      id: i.id,
      number: i.number,
      status: i.status,
      issuedAt: i.issuedAt,
      createdAt: i.createdAt,
      cancelledAt: i.cancelledAt,
      cancelReason: i.cancelReason,
      patient: {
        id: i.patientId,
        name: this.patientName(i, patient?.firstNameEnc, patient?.lastNameEnc),
        birthDate: patient
          ? this.crypto.decryptNullable(patient.birthDateEnc)
          : null,
      },
      payerName: this.crypto.decryptNullable(i.payerNameEnc),
      insurance: patient
        ? {
            scheme: patient.insuranceScheme,
            insurerName: patient.insurerName,
            number: this.crypto.decryptNullable(patient.insuranceNumberEnc),
            insuredName: this.crypto.decryptNullable(patient.insuredNameEnc),
          }
        : null,
      practitioner,
      clinic,
      lines: lines.map((l) => ({
        id: l.id,
        actId: l.actId,
        appointmentId: l.appointmentId,
        performedOn: l.performedOn,
        label: this.crypto.decrypt(l.labelEnc),
        code: l.code,
        quantity: l.quantity,
        unitCents: l.unitCents,
        totalCents: l.quantity * l.unitCents,
      })),
      totalCents: i.totalCents,
      totalInWords: amountInWords(i.totalCents),
      paidCents,
      balanceCents: i.status === 'issued' ? i.totalCents - paidCents : 0,
      payments: pays.map((p) => ({
        id: p.id,
        receiptNumber: p.receiptNumber,
        amountCents: p.amountCents,
        amountInWords: amountInWords(p.amountCents),
        method: p.method,
        reference: p.reference,
        paidOn: p.paidOn,
        cancelledAt: p.cancelledAt,
      })),
    };
  }

  async create(org: OrgContext, userId: string, input: CreateInvoiceInput) {
    const patient = await this.findPatient(org, input.patientId);
    const id = uuidv7();
    const practitionerId = await this.pickPractitioner(
      org,
      userId,
      input.practitionerId,
      input.lines,
    );
    await this.checkLines(org, patient.id, input.lines);
    await this.db.transaction(async (tx) => {
      await tx.insert(invoices).values({
        id,
        organizationId: org.organizationId,
        patientId: patient.id,
        payerNameEnc: this.crypto.encryptNullable(input.payerName),
        practitionerId,
        totalCents: this.total(input.lines),
        createdById: userId,
      });
      await this.insertLines(tx, id, input.lines);
    });
    return this.get(org, id);
  }

  async update(
    org: OrgContext,
    userId: string,
    id: string,
    input: UpdateInvoiceInput,
  ) {
    const i = await this.findDraft(org, id);
    if (input.lines) await this.checkLines(org, i.patientId!, input.lines, id);
    const practitionerId =
      input.practitionerId !== undefined || input.lines
        ? await this.pickPractitioner(
            org,
            userId,
            input.practitionerId ?? i.practitionerId,
            input.lines ?? [],
          )
        : i.practitionerId;
    await this.db.transaction(async (tx) => {
      this.assertDraft(await this.lock(tx, id));
      await tx
        .update(invoices)
        .set({
          practitionerId,
          ...(input.payerName !== undefined && {
            payerNameEnc: this.crypto.encryptNullable(input.payerName),
          }),
          ...(input.lines && { totalCents: this.total(input.lines) }),
        })
        .where(eq(invoices.id, id));
      if (input.lines) {
        await tx.delete(invoiceLines).where(eq(invoiceLines.invoiceId, id));
        await this.insertLines(tx, id, input.lines);
      }
    });
    return this.get(org, id);
  }

  async removeDraft(org: OrgContext, id: string) {
    await this.findDraft(org, id);
    await this.db.transaction(async (tx) => {
      this.assertDraft(await this.lock(tx, id));
      await tx.delete(invoiceLines).where(eq(invoiceLines.invoiceId, id));
      await tx.delete(invoices).where(eq(invoices.id, id));
    });
  }

  async issue(org: OrgContext, id: string) {
    const i = await this.findDraft(org, id);
    if (i.totalCents <= 0)
      throw new BadRequestException(
        'Le montant de la facture doit être positif.',
      );
    if (!i.practitionerId)
      throw new BadRequestException('Choisissez le praticien.');
    const [p] = await this.db
      .select({
        firstNameEnc: patients.firstNameEnc,
        lastNameEnc: patients.lastNameEnc,
      })
      .from(patients)
      .where(eq(patients.id, i.patientId!));
    const now = new Date();
    const year = Number(localDay(now).slice(0, 4));
    await this.db.transaction(async (tx) => {
      const seq = await this.next(tx, org.organizationId, 'invoice', year);
      const [claim] = await tx
        .update(invoices)
        .set({
          status: 'issued',
          number: `F-${year}-${pad(seq)}`,
          issuedAt: now,
          patientNameEnc: this.crypto.encrypt(
            `${this.crypto.decrypt(p.firstNameEnc)} ${this.crypto.decrypt(p.lastNameEnc)}`,
          ),
        })
        .where(and(eq(invoices.id, id), eq(invoices.status, 'draft')));
      // Rolling back also gives the number back: no gap.
      if (claim.affectedRows !== 1)
        throw new ConflictException('Facture déjà émise.');
    });
    return this.get(org, id);
  }

  async cancel(org: OrgContext, id: string, reason: string) {
    await this.find(org, id);
    await this.db.transaction(async (tx) => {
      const i = await this.lock(tx, id);
      if (i.status !== 'issued')
        throw new BadRequestException(
          'Seule une facture émise peut être annulée.',
        );
      const [active] = await tx
        .select({ n: sql<number>`count(*)` })
        .from(invoicePayments)
        .where(
          and(
            eq(invoicePayments.invoiceId, id),
            isNull(invoicePayments.cancelledAt),
          ),
        );
      if (Number(active.n) > 0)
        throw new ConflictException({
          message:
            'Annulez d’abord les paiements de cette facture (remboursement).',
          code: 'has_payments',
        });
      await tx
        .update(invoices)
        .set({
          status: 'cancelled',
          cancelledAt: new Date(),
          cancelReason: reason,
        })
        .where(eq(invoices.id, id));
    });
    return this.get(org, id);
  }

  async addPayment(
    org: OrgContext,
    userId: string,
    id: string,
    input: PaymentInput,
  ) {
    await this.find(org, id);
    const paymentId = uuidv7();
    await this.db.transaction(async (tx) => {
      const i = await this.lock(tx, id);
      if (i.status !== 'issued')
        throw new BadRequestException(
          'Émettez la facture avant d’enregistrer un paiement.',
        );
      const [{ paid }] = await tx
        .select({
          paid: sql<number>`coalesce(sum(${invoicePayments.amountCents}), 0)`,
        })
        .from(invoicePayments)
        .where(
          and(
            eq(invoicePayments.invoiceId, id),
            isNull(invoicePayments.cancelledAt),
          ),
        );
      if (Number(paid) + input.amountCents > i.totalCents)
        throw new BadRequestException({
          message: 'Ce montant dépasse le reste à payer.',
          code: 'over_balance',
        });
      if (!input.allowDuplicate) {
        const [same] = await tx
          .select({ id: invoicePayments.id })
          .from(invoicePayments)
          .where(
            and(
              eq(invoicePayments.invoiceId, id),
              isNull(invoicePayments.cancelledAt),
              eq(invoicePayments.amountCents, input.amountCents),
              eq(invoicePayments.method, input.method),
              eq(invoicePayments.paidOn, input.paidOn),
              gt(invoicePayments.createdAt, samePaymentSince()),
              // Two different references (cheque numbers) are two different payments.
              input.reference
                ? or(
                    isNull(invoicePayments.reference),
                    eq(invoicePayments.reference, input.reference),
                  )
                : undefined,
            ),
          )
          .limit(1);
        if (same) throw duplicatePayment();
      }
      const year = Number(input.paidOn.slice(0, 4));
      const seq = await this.next(tx, org.organizationId, 'receipt', year);
      await tx.insert(invoicePayments).values({
        id: paymentId,
        organizationId: org.organizationId,
        invoiceId: id,
        receiptNumber: `R-${year}-${pad(seq)}`,
        amountCents: input.amountCents,
        method: input.method,
        reference: input.reference,
        paidOn: input.paidOn,
        createdById: userId,
      });
    });
    return { invoice: await this.get(org, id), paymentId };
  }

  async cancelPayment(org: OrgContext, id: string, paymentId: string) {
    await this.find(org, id);
    const [res] = await this.db
      .update(invoicePayments)
      .set({ cancelledAt: new Date() })
      .where(
        and(
          eq(invoicePayments.id, paymentId),
          eq(invoicePayments.invoiceId, id),
          isNull(invoicePayments.cancelledAt),
        ),
      );
    if (res.affectedRows !== 1)
      throw new NotFoundException('Paiement introuvable.');
    return this.get(org, id);
  }

  /** For the accountant: one line per invoice (or per payment), `;`-separated for French Excel. */
  async exportCsv(org: OrgContext, q: ExportQuery): Promise<string> {
    const from = new Date(`${q.from}T00:00:00Z`);
    const to = new Date(new Date(`${q.to}T00:00:00Z`).getTime() + 86_400_000);
    const money = (c: number) => (c / 100).toFixed(2).replace('.', ',');
    if (q.kind === 'payments') {
      const rows = await this.db
        .select({
          p: invoicePayments,
          number: invoices.number,
          patientNameEnc: invoices.patientNameEnc,
        })
        .from(invoicePayments)
        .innerJoin(invoices, eq(invoices.id, invoicePayments.invoiceId))
        .where(
          and(
            eq(invoicePayments.organizationId, org.organizationId),
            gte(invoicePayments.paidOn, q.from),
            sql`${invoicePayments.paidOn} <= ${q.to}`,
          ),
        )
        .orderBy(asc(invoicePayments.receiptNumber));
      return toCsv([
        [
          'Reçu',
          'Date',
          'Facture',
          'Patient',
          'Montant (MAD)',
          'Mode',
          'Référence',
          'Annulé',
        ],
        ...rows.map(({ p, number, patientNameEnc }) => [
          p.receiptNumber,
          p.paidOn,
          number,
          this.crypto.decryptNullable(patientNameEnc),
          money(p.amountCents),
          {
            cash: 'Espèces',
            cheque: 'Chèque',
            transfer: 'Virement',
            card: 'Carte',
          }[p.method],
          p.reference,
          p.cancelledAt ? 'oui' : '',
        ]),
      ]);
    }

    const rows = await this.db
      .select()
      .from(invoices)
      .where(
        and(
          eq(invoices.organizationId, org.organizationId),
          ne(invoices.status, 'draft'),
          gte(invoices.issuedAt, from),
          lt(invoices.issuedAt, to),
        ),
      )
      .orderBy(asc(invoices.number));
    const paid = await this.paidByInvoice(rows.map((r) => r.id));
    return toCsv([
      [
        'Numéro',
        'Date',
        'Patient',
        'Facturé à',
        'Montant (MAD)',
        'Payé (MAD)',
        'Reste (MAD)',
        'Statut',
        'Motif d’annulation',
      ],
      ...rows.map((i) => {
        const p = paid.get(i.id) ?? 0;
        const cancelled = i.status === 'cancelled';
        return [
          i.number,
          localDay(i.issuedAt!),
          this.crypto.decryptNullable(i.patientNameEnc),
          this.crypto.decryptNullable(i.payerNameEnc),
          money(i.totalCents),
          money(p),
          money(cancelled ? 0 : i.totalCents - p),
          cancelled ? 'Annulée' : 'Émise',
          i.cancelReason,
        ];
      }),
    ]);
  }

  private async next(
    tx: Tx,
    organizationId: string,
    kind: 'invoice' | 'receipt',
    year: number,
  ) {
    await tx
      .insert(invoiceCounters)
      .values({ organizationId, kind, year, last: 0 })
      .onDuplicateKeyUpdate({ set: { last: sql`${invoiceCounters.last}` } });
    const where = and(
      eq(invoiceCounters.organizationId, organizationId),
      eq(invoiceCounters.kind, kind),
      eq(invoiceCounters.year, year),
    );
    // The update locks the row until the transaction ends: numbers are handed out one at a time.
    await tx
      .update(invoiceCounters)
      .set({ last: sql`${invoiceCounters.last} + 1` })
      .where(where);
    const [c] = await tx
      .select({ last: invoiceCounters.last })
      .from(invoiceCounters)
      .where(where);
    return c.last;
  }

  /**
   * What each patient was charged (issued invoices), has paid (payments not cancelled) and still
   * owes, most owed first. Invoices of erased files are grouped under `patientId: null`.
   */
  async balances(org: OrgContext) {
    const visible = and(
      eq(invoices.organizationId, org.organizationId),
      eq(invoices.status, 'issued'),
      patientVisible(org, invoices.patientId),
    );
    const charged = await this.db
      .select({
        patientId: invoices.patientId,
        invoiceCount: sql<number>`count(*)`,
        chargedCents: sql<number>`sum(${invoices.totalCents})`,
        lastInvoicedAt: sql<Date>`max(${invoices.issuedAt})`,
      })
      .from(invoices)
      .where(visible)
      .groupBy(invoices.patientId);
    const paid = await this.db
      .select({
        patientId: invoices.patientId,
        paidCents: sql<number>`sum(${invoicePayments.amountCents})`,
        lastPaidOn: sql<string>`max(${invoicePayments.paidOn})`,
      })
      .from(invoicePayments)
      .innerJoin(invoices, eq(invoices.id, invoicePayments.invoiceId))
      .where(and(visible, isNull(invoicePayments.cancelledAt)))
      .groupBy(invoices.patientId);
    const paidBy = new Map(paid.map((p) => [p.patientId, p]));

    const ids = charged.map((c) => c.patientId).filter((x): x is string => !!x);
    const names = new Map(
      ids.length
        ? (
            await this.db
              .select({
                id: patients.id,
                f: patients.firstNameEnc,
                l: patients.lastNameEnc,
              })
              .from(patients)
              .where(inArray(patients.id, ids))
          ).map((p) => [
            p.id,
            `${this.crypto.decrypt(p.f)} ${this.crypto.decrypt(p.l)}`,
          ])
        : [],
    );

    const rows = charged
      .map((c) => {
        const p = paidBy.get(c.patientId);
        const chargedCents = Number(c.chargedCents);
        const paidCents = Number(p?.paidCents ?? 0);
        return {
          patientId: c.patientId,
          patientName: c.patientId ? (names.get(c.patientId) ?? null) : null,
          invoiceCount: Number(c.invoiceCount),
          chargedCents,
          paidCents,
          balanceCents: chargedCents - paidCents,
          lastInvoicedAt: c.lastInvoicedAt ? new Date(c.lastInvoicedAt) : null,
          lastPaidOn: p?.lastPaidOn ? String(p.lastPaidOn).slice(0, 10) : null,
        };
      })
      .sort(
        (a, b) =>
          b.balanceCents - a.balanceCents ||
          (a.patientName ?? '').localeCompare(b.patientName ?? '', 'fr'),
      );
    return {
      patients: rows,
      totals: {
        chargedCents: rows.reduce((s, r) => s + r.chargedCents, 0),
        paidCents: rows.reduce((s, r) => s + r.paidCents, 0),
        balanceCents: rows.reduce((s, r) => s + r.balanceCents, 0),
        owingCount: rows.filter((r) => r.balanceCents > 0).length,
      },
    };
  }

  private async paidByInvoice(ids: string[]) {
    if (!ids.length) return new Map<string, number>();
    const rows = await this.db
      .select({
        invoiceId: invoicePayments.invoiceId,
        paid: sql<number>`sum(${invoicePayments.amountCents})`,
      })
      .from(invoicePayments)
      .where(
        and(
          inArray(invoicePayments.invoiceId, ids),
          isNull(invoicePayments.cancelledAt),
        ),
      )
      .groupBy(invoicePayments.invoiceId);
    return new Map(rows.map((r) => [r.invoiceId, Number(r.paid)]));
  }

  /** Issued invoices keep the name they were issued with; drafts show the file's current name. */
  private patientName(
    i: InvoiceRow,
    firstNameEnc?: string | null,
    lastNameEnc?: string | null,
  ) {
    if (i.patientNameEnc) return this.crypto.decrypt(i.patientNameEnc);
    if (firstNameEnc && lastNameEnc)
      return `${this.crypto.decrypt(firstNameEnc)} ${this.crypto.decrypt(lastNameEnc)}`;
    return null;
  }

  private total(lines: InvoiceLineInput[]) {
    return lines.reduce((s, l) => s + l.quantity * l.unitCents, 0);
  }

  private async insertLines(
    tx: Tx,
    invoiceId: string,
    lines: InvoiceLineInput[],
  ) {
    await tx.insert(invoiceLines).values(
      lines.map((l, position) => ({
        invoiceId,
        position,
        actId: l.actId ?? null,
        appointmentId: l.appointmentId ?? null,
        performedOn: l.performedOn,
        labelEnc: this.crypto.encrypt(l.label),
        code: l.code,
        quantity: l.quantity,
        unitCents: l.unitCents,
      })),
    );
  }

  private async checkLines(
    org: OrgContext,
    patientId: string,
    lines: InvoiceLineInput[],
    exceptInvoiceId?: string,
  ) {
    const actIds = [
      ...new Set(lines.map((l) => l.actId).filter((x): x is string => !!x)),
    ];
    if (actIds.length) {
      const found = await this.db
        .select({ id: billingActs.id })
        .from(billingActs)
        .where(
          and(
            inArray(billingActs.id, actIds),
            eq(billingActs.organizationId, org.organizationId),
          ),
        );
      if (found.length !== actIds.length)
        throw new BadRequestException('Acte inconnu.');
    }
    const apptIds = lines
      .map((l) => l.appointmentId)
      .filter((x): x is string => !!x);
    if (new Set(apptIds).size !== apptIds.length)
      throw new BadRequestException('Un rendez-vous est facturé deux fois.');
    if (!apptIds.length) return;
    const found = await this.db
      .select({ id: appointments.id })
      .from(appointments)
      .where(
        and(
          inArray(appointments.id, apptIds),
          eq(appointments.organizationId, org.organizationId),
          eq(appointments.patientId, patientId),
        ),
      );
    if (found.length !== apptIds.length)
      throw new BadRequestException('Rendez-vous inconnu pour ce patient.');
    const billed = await this.db
      .select({ id: invoiceLines.appointmentId })
      .from(invoiceLines)
      .innerJoin(invoices, eq(invoices.id, invoiceLines.invoiceId))
      .where(
        and(
          inArray(invoiceLines.appointmentId, apptIds),
          ne(invoices.status, 'cancelled'),
          exceptInvoiceId ? ne(invoices.id, exceptInvoiceId) : undefined,
        ),
      );
    if (billed.length)
      throw new ConflictException({
        message: 'Ce rendez-vous est déjà sur une autre facture.',
        code: 'already_billed',
      });
  }

  /**
   * The clinician named on the invoice: the one chosen, else the user if they see patients,
   * else the clinician of the first appointment billed.
   */
  private async pickPractitioner(
    org: OrgContext,
    userId: string,
    chosen: string | null | undefined,
    lines: InvoiceLineInput[],
  ): Promise<string | null> {
    let id = chosen ?? (org.role === 'assistant' ? null : userId);
    const firstAppt = lines.find((l) => l.appointmentId)?.appointmentId;
    if (!id && firstAppt) {
      const [a] = await this.db
        .select({ practitionerId: appointments.practitionerId })
        .from(appointments)
        .where(eq(appointments.id, firstAppt));
      id = a?.practitionerId ?? null;
    }
    if (!id) return null;
    const [m] = await this.db
      .select({ role: memberships.role })
      .from(memberships)
      .where(
        and(
          eq(memberships.organizationId, org.organizationId),
          eq(memberships.userId, id),
        ),
      );
    if (!m || m.role === 'assistant')
      throw new BadRequestException('Ce membre ne reçoit pas de patients.');
    return id;
  }

  private async find(org: OrgContext, id: string): Promise<InvoiceRow> {
    const [i] = await this.db
      .select()
      .from(invoices)
      .where(
        and(
          eq(invoices.id, id),
          eq(invoices.organizationId, org.organizationId),
          patientVisible(org, invoices.patientId),
        ),
      );
    if (!i) throw new NotFoundException('Facture introuvable.');
    return i;
  }

  /**
   * Holds the invoice until the transaction ends. Its status must be read from here: issuing,
   * cancelling, editing or paying at the same moment could have changed it since.
   */
  private async lock(tx: Tx, id: string): Promise<InvoiceRow> {
    const [i] = await tx
      .select()
      .from(invoices)
      .where(eq(invoices.id, id))
      .for('update');
    if (!i) throw new NotFoundException('Facture introuvable.');
    return i;
  }

  private async findDraft(org: OrgContext, id: string) {
    const i = await this.find(org, id);
    this.assertDraft(i);
    return i;
  }

  private assertDraft(i: InvoiceRow) {
    if (i.status !== 'draft')
      throw new ConflictException({
        message: 'Une facture émise ne se modifie plus.',
        code: 'not_draft',
      });
  }

  private async findPatient(org: OrgContext, patientId: string) {
    const where: SQL | undefined = and(
      eq(patients.id, patientId),
      eq(patients.organizationId, org.organizationId),
      patientVisible(org, patients.id),
    );
    const [p] = await this.db.select().from(patients).where(where);
    if (!p) throw new NotFoundException('Patient not found');
    return p;
  }
}
