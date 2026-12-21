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
import { OrgGuard } from '../organizations/org.guard.js';
import {
  createExerciseSchema,
  createPrescriptionSchema,
  createGoalSchema,
  createTherapySessionSchema,
  patientQuery,
  updateExerciseSchema,
  updatePrescriptionSchema,
  updateGoalSchema,
  updateTherapySessionSchema,
  type CreateExerciseInput,
  type CreatePrescriptionInput,
  type CreateGoalInput,
  type CreateTherapySessionInput,
  type UpdateExerciseInput,
  type UpdatePrescriptionInput,
  type UpdateGoalInput,
  type UpdateTherapySessionInput,
} from './therapy.schemas.js';
import { ExercisesService } from './exercises.service.js';
import { PrescriptionsService } from './prescriptions.service.js';
import { TherapyService } from './therapy.service.js';

/** Clinical content: clinicians and managers only, every access audited (never the text). */
@Controller('therapy')
@UseGuards(OrgGuard)
@Roles('owner', 'admin', 'practitioner')
export class TherapyController {
  constructor(
    private readonly therapy: TherapyService,
    private readonly exercises: ExercisesService,
    private readonly prescriptions: PrescriptionsService,
    private readonly audit: AuditService,
  ) {}

  @Get('prescriptions')
  listPrescriptions(
    @CurrentOrg() org: OrgContext,
    @Query(new ZodPipe(patientQuery)) q: { patientId: string },
  ) {
    // Shown with the goals on the follow-up page: audited there (therapy.view).
    return this.prescriptions.list(org, q.patientId);
  }

  @Post('prescriptions')
  async createPrescription(
    @CurrentOrg() org: OrgContext,
    @CurrentUser() user: AuthUser,
    @Body(new ZodPipe(createPrescriptionSchema)) body: CreatePrescriptionInput,
    @Req() req: Request,
  ) {
    const p = await this.prescriptions.create(org, user.id, body);
    await this.log(
      'therapy.prescription_create',
      'prescription',
      p.id,
      org,
      user,
      req,
      {
        patientId: body.patientId,
      },
    );
    return p;
  }

  @Patch('prescriptions/:id')
  async updatePrescription(
    @CurrentOrg() org: OrgContext,
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(updatePrescriptionSchema)) body: UpdatePrescriptionInput,
    @Req() req: Request,
  ) {
    const p = await this.prescriptions.update(org, id, body);
    await this.log(
      'therapy.prescription_update',
      'prescription',
      id,
      org,
      user,
      req,
      {
        patientId: p.patientId,
        fields: Object.keys(body),
      },
    );
    return p;
  }

  @Get('prescriptions/:id/calendar')
  async prescriptionCalendar(
    @CurrentOrg() org: OrgContext,
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: Request,
  ) {
    const data = await this.prescriptions.calendar(org, id);
    await this.log(
      'therapy.prescription_calendar',
      'prescription',
      id,
      org,
      user,
      req,
      {
        patientId: data.prescription.patientId,
      },
    );
    return data;
  }

  @Get('exercises')
  listExercises(
    @CurrentOrg() org: OrgContext,
    @Query(new ZodPipe(patientQuery)) q: { patientId: string },
  ) {
    // Shown with the goals on the follow-up page: audited there (therapy.view).
    return this.exercises.list(org, q.patientId);
  }

  @Post('exercises')
  async createExercise(
    @CurrentOrg() org: OrgContext,
    @CurrentUser() user: AuthUser,
    @Body(new ZodPipe(createExerciseSchema)) body: CreateExerciseInput,
    @Req() req: Request,
  ) {
    const ex = await this.exercises.create(org, user.id, body);
    await this.log(
      'therapy.exercise_create',
      'home_exercise',
      ex.id,
      org,
      user,
      req,
      {
        patientId: body.patientId,
      },
    );
    return ex;
  }

  @Patch('exercises/:id')
  async updateExercise(
    @CurrentOrg() org: OrgContext,
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(updateExerciseSchema)) body: UpdateExerciseInput,
    @Req() req: Request,
  ) {
    const ex = await this.exercises.update(org, id, body);
    await this.log(
      'therapy.exercise_update',
      'home_exercise',
      id,
      org,
      user,
      req,
      {
        patientId: ex.patientId,
        fields: Object.keys(body),
      },
    );
    return ex;
  }

  @Get('goals')
  async goals(
    @CurrentOrg() org: OrgContext,
    @CurrentUser() user: AuthUser,
    @Query(new ZodPipe(patientQuery)) q: { patientId: string },
    @Req() req: Request,
  ) {
    const goals = await this.therapy.listGoals(org, q.patientId);
    await this.log('therapy.view', 'patient', q.patientId, org, user, req);
    return goals;
  }

  @Post('goals')
  async createGoal(
    @CurrentOrg() org: OrgContext,
    @CurrentUser() user: AuthUser,
    @Body(new ZodPipe(createGoalSchema)) body: CreateGoalInput,
    @Req() req: Request,
  ) {
    const goal = await this.therapy.createGoal(org, user.id, body);
    await this.log(
      'therapy.goal_create',
      'therapy_goal',
      goal.id,
      org,
      user,
      req,
      { patientId: body.patientId },
    );
    return goal;
  }

  @Patch('goals/:id')
  async updateGoal(
    @CurrentOrg() org: OrgContext,
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(updateGoalSchema)) body: UpdateGoalInput,
    @Req() req: Request,
  ) {
    const goal = await this.therapy.updateGoal(org, id, body);
    await this.log('therapy.goal_update', 'therapy_goal', id, org, user, req, {
      patientId: goal.patientId,
      fields: Object.keys(body),
      status: body.status,
    });
    return goal;
  }

  @Get('sessions')
  sessions(
    @CurrentOrg() org: OrgContext,
    @Query(new ZodPipe(patientQuery)) q: { patientId: string },
  ) {
    // Viewed with the goals on the same page: one audit entry there.
    return this.therapy.listSessions(org, q.patientId);
  }

  @Post('sessions')
  async createSession(
    @CurrentOrg() org: OrgContext,
    @CurrentUser() user: AuthUser,
    @Body(new ZodPipe(createTherapySessionSchema))
    body: CreateTherapySessionInput,
    @Req() req: Request,
  ) {
    const session = await this.therapy.createSession(org, user.id, body);
    await this.log(
      'therapy.session_create',
      'therapy_session',
      session.id,
      org,
      user,
      req,
      { patientId: body.patientId },
    );
    return session;
  }

  @Put('sessions/:id')
  async updateSession(
    @CurrentOrg() org: OrgContext,
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(updateTherapySessionSchema))
    body: UpdateTherapySessionInput,
    @Req() req: Request,
  ) {
    const session = await this.therapy.updateSession(org, id, body);
    await this.log(
      'therapy.session_update',
      'therapy_session',
      id,
      org,
      user,
      req,
      { patientId: session.patientId },
    );
    return session;
  }

  @Delete('sessions/:id')
  @HttpCode(204)
  async deleteSession(
    @CurrentOrg() org: OrgContext,
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: Request,
  ) {
    const { patientId } = await this.therapy.deleteSession(org, id);
    await this.log(
      'therapy.session_delete',
      'therapy_session',
      id,
      org,
      user,
      req,
      { patientId },
    );
  }

  private log(
    action: string,
    entityType: string,
    entityId: string,
    org: OrgContext,
    user: AuthUser,
    req: Request,
    metadata?: Record<string, unknown>,
  ) {
    return this.audit.log({
      action,
      entityType,
      entityId,
      organizationId: org.organizationId,
      userId: user.id,
      client: clientInfo(req),
      metadata,
    });
  }
}
