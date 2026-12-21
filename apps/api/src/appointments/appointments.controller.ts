import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { AuditService } from '../audit/audit.service.js';
import { CurrentOrg, CurrentUser } from '../common/decorators.js';
import { clientInfo, type AuthUser, type OrgContext } from '../common/types.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { OrgGuard } from '../organizations/org.guard.js';
import {
  createAppointmentSchema,
  listAppointmentsQuery,
  updateAppointmentSchema,
  type CreateAppointmentInput,
  type ListAppointmentsQuery,
  type UpdateAppointmentInput,
} from './appointments.schemas.js';
import { AppointmentsService } from './appointments.service.js';
import { MessagingService } from './messaging.service.js';

@Controller('appointments')
@UseGuards(OrgGuard)
export class AppointmentsController {
  constructor(
    private readonly appointments: AppointmentsService,
    private readonly messaging: MessagingService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  async list(
    @CurrentOrg() org: OrgContext,
    @Query(new ZodPipe(listAppointmentsQuery)) q: ListAppointmentsQuery,
  ) {
    return {
      reminderChannel: this.messaging.channel,
      appointments: await this.appointments.list(org, q),
    };
  }

  @Post()
  async create(
    @CurrentOrg() org: OrgContext,
    @CurrentUser() user: AuthUser,
    @Body(new ZodPipe(createAppointmentSchema)) body: CreateAppointmentInput,
    @Req() req: Request,
  ) {
    const a = await this.appointments.create(org, user.id, body);
    await this.log('appointment.create', a.id, org, user, req, {
      patientId: a.patient.id,
      practitionerId: a.practitioner.id,
    });
    return a;
  }

  @Patch(':id')
  async update(
    @CurrentOrg() org: OrgContext,
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(updateAppointmentSchema)) body: UpdateAppointmentInput,
    @Req() req: Request,
  ) {
    const a = await this.appointments.update(org, id, body);
    await this.log('appointment.update', id, org, user, req, {
      patientId: a.patient.id,
      fields: Object.keys(body),
      status: body.status,
    });
    return a;
  }

  private log(
    action: string,
    id: string,
    org: OrgContext,
    user: AuthUser,
    req: Request,
    metadata: Record<string, unknown>,
  ) {
    return this.audit.log({
      action,
      entityType: 'appointment',
      entityId: id,
      organizationId: org.organizationId,
      userId: user.id,
      client: clientInfo(req),
      metadata,
    });
  }
}
