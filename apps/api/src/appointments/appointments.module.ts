import { Module } from '@nestjs/common';
import { OrganizationsModule } from '../organizations/organizations.module.js';
import { AppointmentRemindersService } from './appointment-reminders.service.js';
import { AppointmentsController } from './appointments.controller.js';
import { AppointmentsService } from './appointments.service.js';
import { MessagingService } from './messaging.service.js';

@Module({
  imports: [OrganizationsModule],
  controllers: [AppointmentsController],
  providers: [
    AppointmentsService,
    MessagingService,
    AppointmentRemindersService,
  ],
  exports: [AppointmentsService],
})
export class AppointmentsModule {}
