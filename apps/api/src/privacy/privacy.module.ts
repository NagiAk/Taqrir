import { Module } from '@nestjs/common';
import { InvoicingModule } from '../invoicing/invoicing.module.js';
import { MailModule } from '../mail/mail.module.js';
import { OrganizationsModule } from '../organizations/organizations.module.js';
import { PatientsModule } from '../patients/patients.module.js';
import { RecordingsModule } from '../recordings/recordings.module.js';
import { PrivacyController } from './privacy.controller.js';
import { ClinicExportService } from './clinic-export.service.js';
import { PrivacyService } from './privacy.service.js';

@Module({
  imports: [
    OrganizationsModule,
    PatientsModule,
    RecordingsModule,
    InvoicingModule,
    MailModule,
  ],
  controllers: [PrivacyController],
  providers: [PrivacyService, ClinicExportService],
})
export class PrivacyModule {}
