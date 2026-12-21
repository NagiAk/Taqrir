import { Module } from '@nestjs/common';
import { AppointmentsModule } from '../appointments/appointments.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { InvoicingModule } from '../invoicing/invoicing.module.js';
import { PatientsModule } from '../patients/patients.module.js';
import { RecordingsModule } from '../recordings/recordings.module.js';
import { ReportsModule } from '../reports/reports.module.js';
import { SessionsModule } from '../sessions/sessions.module.js';
import { TherapyModule } from '../therapy/therapy.module.js';
import { DemoCleanupService } from './demo-cleanup.service.js';
import { DemoController } from './demo.controller.js';
import { DemoService } from './demo.service.js';

@Module({
  imports: [
    AuthModule,
    PatientsModule,
    SessionsModule,
    ReportsModule,
    TherapyModule,
    AppointmentsModule,
    InvoicingModule,
    RecordingsModule,
  ],
  controllers: [DemoController],
  providers: [DemoService, DemoCleanupService],
  exports: [DemoService],
})
export class DemoModule {}
