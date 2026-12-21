import { Module } from '@nestjs/common';
import { OrganizationsModule } from '../organizations/organizations.module.js';
import { PatientsModule } from '../patients/patients.module.js';
import { TherapyModule } from '../therapy/therapy.module.js';
import {
  PublicSharesController,
  SharesController,
} from './shares.controller.js';
import { SharesService } from './shares.service.js';

@Module({
  imports: [OrganizationsModule, PatientsModule, TherapyModule],
  controllers: [SharesController, PublicSharesController],
  providers: [SharesService],
})
export class SharesModule {}
