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
  Put,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { AuditService } from '../audit/audit.service.js';
import { CurrentOrg, CurrentUser, Roles } from '../common/decorators.js';
import { clientInfo, type AuthUser, type OrgContext } from '../common/types.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { setPatientCategoriesSchema } from '../categories/categories.schemas.js';
import { OrgGuard } from '../organizations/org.guard.js';
import {
  createPatientSchema,
  grantConsentSchema,
  guardianSchema,
  listPatientsQuery,
  updatePatientSchema,
  type CreatePatientInput,
  type GrantConsentInput,
  type GuardianInput,
  type ListPatientsQuery,
  type UpdatePatientInput,
} from './patients.schemas.js';
import { PatientsService } from './patients.service.js';

/**
 * Patient records are health data: every read and write is written to the audit log.
 * Any clinic member (assistants included) manages identity and consent; archiving is
 * reserved to clinicians and managers.
 */
@Controller('patients')
@UseGuards(OrgGuard)
export class PatientsController {
  constructor(
    private readonly patients: PatientsService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  async list(
    @CurrentOrg() org: OrgContext,
    @CurrentUser() user: AuthUser,
    @Query(new ZodPipe(listPatientsQuery)) query: ListPatientsQuery,
    @Req() req: Request,
  ) {
    const list = await this.patients.list(org, query);
    // The search term itself may be a name: only log that a search happened.
    await this.log('patient.list', null, org, user, req, {
      count: list.length,
      searched: !!query.search,
    });
    return list;
  }

  @Post()
  async create(
    @CurrentOrg() org: OrgContext,
    @CurrentUser() user: AuthUser,
    @Body(new ZodPipe(createPatientSchema)) body: CreatePatientInput,
    @Req() req: Request,
  ) {
    const patient = await this.patients.create(org, user.id, body);
    await this.log('patient.create', patient.id, org, user, req);
    return patient;
  }

  @Get(':id')
  async get(
    @CurrentOrg() org: OrgContext,
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: Request,
  ) {
    const patient = await this.patients.get(org, id);
    await this.log('patient.view', id, org, user, req);
    return patient;
  }

  @Patch(':id')
  async update(
    @CurrentOrg() org: OrgContext,
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(updatePatientSchema)) body: UpdatePatientInput,
    @Req() req: Request,
  ) {
    const patient = await this.patients.update(org, id, body);
    await this.log('patient.update', id, org, user, req, {
      fields: Object.keys(body),
    });
    return patient;
  }

  @Post(':id/archive')
  @HttpCode(200)
  @Roles('owner', 'admin', 'practitioner')
  async archive(
    @CurrentOrg() org: OrgContext,
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: Request,
  ) {
    const patient = await this.patients.setArchived(org, id, true);
    await this.log('patient.archive', id, org, user, req);
    return patient;
  }

  @Post(':id/restore')
  @HttpCode(200)
  @Roles('owner', 'admin', 'practitioner')
  async restore(
    @CurrentOrg() org: OrgContext,
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: Request,
  ) {
    const patient = await this.patients.setArchived(org, id, false);
    await this.log('patient.restore', id, org, user, req);
    return patient;
  }

  @Post(':id/guardians')
  async addGuardian(
    @CurrentOrg() org: OrgContext,
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(guardianSchema)) body: GuardianInput,
    @Req() req: Request,
  ) {
    const patient = await this.patients.addGuardian(org, id, body);
    await this.log('patient.guardian_add', id, org, user, req);
    return patient;
  }

  @Delete(':id/guardians/:guardianId')
  async removeGuardian(
    @CurrentOrg() org: OrgContext,
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('guardianId', ParseUUIDPipe) guardianId: string,
    @Req() req: Request,
  ) {
    const patient = await this.patients.removeGuardian(org, id, guardianId);
    await this.log('patient.guardian_remove', id, org, user, req, {
      guardianId,
    });
    return patient;
  }

  @Post(':id/consents')
  async grantConsent(
    @CurrentOrg() org: OrgContext,
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(grantConsentSchema)) body: GrantConsentInput,
    @Req() req: Request,
  ) {
    const { consentId, patient } = await this.patients.grantConsent(
      org,
      user.id,
      id,
      body,
    );
    await this.log('consent.grant', id, org, user, req, {
      consentId,
      type: body.type,
      grantedBy: body.grantedBy,
      method: body.method,
    });
    return patient;
  }

  @Post(':id/consents/:consentId/revoke')
  @HttpCode(200)
  async revokeConsent(
    @CurrentOrg() org: OrgContext,
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('consentId', ParseUUIDPipe) consentId: string,
    @Req() req: Request,
  ) {
    const patient = await this.patients.revokeConsent(org, id, consentId);
    await this.log('consent.revoke', id, org, user, req, { consentId });
    return patient;
  }

  private log(
    action: string,
    patientId: string | null,
    org: OrgContext,
    user: AuthUser,
    req: Request,
    metadata?: Record<string, unknown>,
  ) {
    return this.audit.log({
      action,
      entityType: 'patient',
      entityId: patientId,
      organizationId: org.organizationId,
      userId: user.id,
      client: clientInfo(req),
      metadata,
    });
  }

  @Put(':id/categories')
  async setCategories(
    @CurrentOrg() org: OrgContext,
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(setPatientCategoriesSchema))
    body: { categoryIds: string[] },
    @Req() req: Request,
  ) {
    const { added, removed, patient } = await this.patients.setCategories(
      org,
      id,
      body.categoryIds,
    );
    await this.audit.log({
      action: 'patient.categories_update',
      entityType: 'patient',
      entityId: id,
      organizationId: org.organizationId,
      userId: user.id,
      client: clientInfo(req),
      metadata: { added, removed },
    });
    return patient ?? { id, hidden: true };
  }
}
