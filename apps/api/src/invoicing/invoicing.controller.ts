import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { AuditService } from '../audit/audit.service.js';
import { CurrentOrg, CurrentUser, Roles } from '../common/decorators.js';
import { clientInfo, type AuthUser, type OrgContext } from '../common/types.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { OrgGuard } from '../organizations/org.guard.js';
import {
  cancelInvoiceSchema,
  createActSchema,
  createInvoiceSchema,
  exportQuery,
  insuranceSchema,
  listInvoicesQuery,
  paymentSchema,
  updateActSchema,
  updateInvoiceSchema,
  type CreateActInput,
  type CreateInvoiceInput,
  type ExportQuery,
  type InsuranceInput,
  type ListInvoicesQuery,
  type PaymentInput,
  type UpdateActInput,
  type UpdateInvoiceInput,
} from './invoicing.schemas.js';
import { InvoicingService } from './invoicing.service.js';

/**
 * Patients' invoices and receipts. Every member, assistants included (the front desk bills),
 * for the patients they can see. The price list, cancellations and the accountant's export are
 * for owners and admins.
 */
@Controller('invoicing')
@UseGuards(OrgGuard)
export class InvoicingController {
  constructor(
    private readonly invoicing: InvoicingService,
    private readonly audit: AuditService,
  ) {}

  @Get('acts')
  acts(@CurrentOrg() org: OrgContext, @Query('all') all?: string) {
    return this.invoicing.listActs(org, all === 'true');
  }

  @Post('acts')
  @Roles('owner', 'admin')
  createAct(
    @CurrentOrg() org: OrgContext,
    @Body(new ZodPipe(createActSchema)) body: CreateActInput,
  ) {
    return this.invoicing.createAct(org, body);
  }

  @Patch('acts/:id')
  @Roles('owner', 'admin')
  updateAct(
    @CurrentOrg() org: OrgContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(updateActSchema)) body: UpdateActInput,
  ) {
    return this.invoicing.updateAct(org, id, body);
  }

  @Get('patients/:id/insurance')
  insurance(
    @CurrentOrg() org: OrgContext,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.invoicing.insurance(org, id);
  }

  @Patch('patients/:id/insurance')
  async setInsurance(
    @CurrentOrg() org: OrgContext,
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(insuranceSchema)) body: InsuranceInput,
    @Req() req: Request,
  ) {
    const out = await this.invoicing.setInsurance(org, id, body);
    await this.audit.log({
      action: 'patient.insurance_update',
      entityType: 'patient',
      entityId: id,
      organizationId: org.organizationId,
      userId: user.id,
      client: clientInfo(req),
      metadata: { fields: Object.keys(body) },
    });
    return out;
  }

  @Get('patients/:id/unbilled')
  unbilled(
    @CurrentOrg() org: OrgContext,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.invoicing.unbilled(org, id);
  }

  @Get('balances')
  balances(@CurrentOrg() org: OrgContext) {
    return this.invoicing.balances(org);
  }

  @Get('invoices')
  list(
    @CurrentOrg() org: OrgContext,
    @Query(new ZodPipe(listInvoicesQuery)) q: ListInvoicesQuery,
  ) {
    return this.invoicing.list(org, q);
  }

  @Get('export')
  @Roles('owner', 'admin')
  async export(
    @CurrentOrg() org: OrgContext,
    @CurrentUser() user: AuthUser,
    @Query(new ZodPipe(exportQuery)) q: ExportQuery,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const csv = await this.invoicing.exportCsv(org, q);
    await this.audit.log({
      action: 'invoicing.export',
      entityType: 'organization',
      entityId: org.organizationId,
      organizationId: org.organizationId,
      userId: user.id,
      client: clientInfo(req),
      metadata: { ...q },
    });
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${q.kind === 'payments' ? 'encaissements' : 'factures'}-${q.from}-${q.to}.csv"`,
    );
    res.setHeader('Cache-Control', 'no-store');
    return csv;
  }

  @Get('invoices/:id')
  get(@CurrentOrg() org: OrgContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.invoicing.get(org, id);
  }

  @Post('invoices')
  async create(
    @CurrentOrg() org: OrgContext,
    @CurrentUser() user: AuthUser,
    @Body(new ZodPipe(createInvoiceSchema)) body: CreateInvoiceInput,
    @Req() req: Request,
  ) {
    const i = await this.invoicing.create(org, user.id, body);
    await this.log('invoice.create', i.id, org, user, req, {
      patientId: body.patientId,
    });
    return i;
  }

  @Patch('invoices/:id')
  update(
    @CurrentOrg() org: OrgContext,
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(updateInvoiceSchema)) body: UpdateInvoiceInput,
  ) {
    return this.invoicing.update(org, user.id, id, body);
  }

  @Delete('invoices/:id')
  @HttpCode(204)
  async remove(
    @CurrentOrg() org: OrgContext,
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: Request,
  ) {
    await this.invoicing.removeDraft(org, id);
    await this.log('invoice.delete_draft', id, org, user, req);
  }

  @Post('invoices/:id/issue')
  @HttpCode(200)
  async issue(
    @CurrentOrg() org: OrgContext,
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: Request,
  ) {
    const i = await this.invoicing.issue(org, id);
    await this.log('invoice.issue', id, org, user, req, {
      number: i.number,
      totalCents: i.totalCents,
    });
    return i;
  }

  @Post('invoices/:id/cancel')
  @HttpCode(200)
  @Roles('owner', 'admin')
  async cancel(
    @CurrentOrg() org: OrgContext,
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(cancelInvoiceSchema)) body: { reason: string },
    @Req() req: Request,
  ) {
    const i = await this.invoicing.cancel(org, id, body.reason);
    await this.log('invoice.cancel', id, org, user, req, { number: i.number });
    return i;
  }

  @Post('invoices/:id/payments')
  async pay(
    @CurrentOrg() org: OrgContext,
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(paymentSchema)) body: PaymentInput,
    @Req() req: Request,
  ) {
    const { invoice, paymentId } = await this.invoicing.addPayment(
      org,
      user.id,
      id,
      body,
    );
    await this.log('invoice.payment', id, org, user, req, {
      paymentId,
      amountCents: body.amountCents,
      method: body.method,
    });
    return invoice;
  }

  @Post('invoices/:id/payments/:paymentId/cancel')
  @HttpCode(200)
  @Roles('owner', 'admin')
  async cancelPayment(
    @CurrentOrg() org: OrgContext,
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('paymentId', ParseUUIDPipe) paymentId: string,
    @Req() req: Request,
  ) {
    const i = await this.invoicing.cancelPayment(org, id, paymentId);
    await this.log('invoice.payment_cancel', id, org, user, req, { paymentId });
    return i;
  }

  private log(
    action: string,
    id: string,
    org: OrgContext,
    user: AuthUser,
    req: Request,
    metadata?: Record<string, unknown>,
  ) {
    return this.audit.log({
      action,
      entityType: 'invoice',
      entityId: id,
      organizationId: org.organizationId,
      userId: user.id,
      client: clientInfo(req),
      metadata,
    });
  }
}
