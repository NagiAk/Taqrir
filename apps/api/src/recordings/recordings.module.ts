import { Module } from '@nestjs/common';
import { OrganizationsModule } from '../organizations/organizations.module.js';
import { SessionsModule } from '../sessions/sessions.module.js';
import { AudioStorageService } from './audio-storage.service.js';
import { RecordingsController } from './recordings.controller.js';
import { RecordingsService } from './recordings.service.js';
import { TranscriptionService } from './transcription.service.js';

@Module({
  imports: [OrganizationsModule, SessionsModule],
  controllers: [RecordingsController],
  providers: [RecordingsService, AudioStorageService, TranscriptionService],
  exports: [RecordingsService, AudioStorageService],
})
export class RecordingsModule {}
