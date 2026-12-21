import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AuditModule } from './audit/audit.module.js';
import { AuthModule } from './auth/auth.module.js';
import { JwtAuthGuard } from './auth/jwt-auth.guard.js';
import { validateEnv } from './config.js';
import { DbModule } from './db/db.module.js';
import { HealthController } from './health/health.controller.js';
import { OrganizationsModule } from './organizations/organizations.module.js';
import { TemplatesModule } from './templates/templates.module.js';
import { PatientsModule } from './patients/patients.module.js';
import { CategoriesModule } from './categories/categories.module.js';
import { CryptoModule } from './crypto/crypto.module.js';
import { SessionsModule } from './sessions/sessions.module.js';
import { RecordingsModule } from './recordings/recordings.module.js';
import { ReportsModule } from './reports/reports.module.js';
import { TherapyModule } from './therapy/therapy.module.js';
import { AppointmentsModule } from './appointments/appointments.module.js';
import { PrivacyModule } from './privacy/privacy.module.js';
import { SharesModule } from './shares/shares.module.js';
import { InvoicingModule } from './invoicing/invoicing.module.js';
import { AiModule } from './ai/ai.module.js';
import { MailModule } from './mail/mail.module.js';
import { SmsModule } from './sms/sms.module.js';
import { AccessModule } from './access/access.module.js';
import { BillingModule } from './billing/billing.module.js';
import { DemoModule } from './demo/demo.module.js';
import { MonitoringModule } from './monitoring/monitoring.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validate: validateEnv }),
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 120 }]),
    DbModule,
    AuditModule,
    CryptoModule,
    CategoriesModule,
    OrganizationsModule,
    AuthModule,
    TemplatesModule,
    PatientsModule,
    SessionsModule,
    AiModule,
    MailModule,
    MonitoringModule,
    SmsModule,
    AccessModule,
    BillingModule,
    RecordingsModule,
    ReportsModule,
    TherapyModule,
    AppointmentsModule,
    PrivacyModule,
    SharesModule,
    InvoicingModule,
    DemoModule,
  ],
  controllers: [HealthController],
  providers: [
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useExisting: JwtAuthGuard },
  ],
})
export class AppModule {}
