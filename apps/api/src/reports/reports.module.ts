import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { OrganizationsModule } from '../organizations/organizations.module.js';
import { PatientsModule } from '../patients/patients.module.js';
import { RecordingsModule } from '../recordings/recordings.module.js';
import { SessionsModule } from '../sessions/sessions.module.js';
import { ReportCollabService } from './report-collab.service.js';
import { ReportsController } from './reports.controller.js';
import { ReportsService } from './reports.service.js';

@Module({
  imports: [
    AuthModule,
    OrganizationsModule,
    PatientsModule,
    SessionsModule,
    RecordingsModule,
  ],
  controllers: [ReportsController],
  providers: [ReportsService, ReportCollabService],
  exports: [ReportCollabService, ReportsService],
})
export class ReportsModule {}
