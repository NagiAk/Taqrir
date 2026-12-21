import { Global, Module } from '@nestjs/common';
import { AccessRemindersService } from './access-reminders.service.js';
import { AccessService } from './access.service.js';
import { PhoneVerificationService } from './phone-verification.service.js';

@Global()
@Module({
  providers: [AccessService, PhoneVerificationService, AccessRemindersService],
  exports: [AccessService, PhoneVerificationService, AccessRemindersService],
})
export class AccessModule {}
