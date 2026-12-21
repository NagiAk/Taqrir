import { Module } from '@nestjs/common';
import { OrganizationsModule } from '../organizations/organizations.module.js';
import { PatientsModule } from '../patients/patients.module.js';
import { TherapyController } from './therapy.controller.js';
import { ExercisesService } from './exercises.service.js';
import { PrescriptionsService } from './prescriptions.service.js';
import { TherapyService } from './therapy.service.js';

@Module({
  imports: [OrganizationsModule, PatientsModule],
  controllers: [TherapyController],
  providers: [TherapyService, ExercisesService, PrescriptionsService],
  exports: [TherapyService, ExercisesService, PrescriptionsService],
})
export class TherapyModule {}
