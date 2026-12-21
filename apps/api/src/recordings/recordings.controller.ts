import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Req,
  StreamableFile,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import { memoryStorage } from 'multer';
import { AuditService } from '../audit/audit.service.js';
import { CurrentOrg, CurrentUser, Roles } from '../common/decorators.js';
import { clientInfo, type AuthUser, type OrgContext } from '../common/types.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { OrgGuard } from '../organizations/org.guard.js';
import {
  updateTranscriptSchema,
  uploadFieldsSchema,
  type UpdateTranscriptInput,
} from './recordings.schemas.js';
import { RecordingsService } from './recordings.service.js';

const MAX_BYTES = Number(process.env.AUDIO_MAX_MB ?? 150) * 1024 * 1024;

/** Session audio and its transcript. Clinical content: assistants have no access. */
@Controller('sessions/:sessionId/recordings')
@UseGuards(OrgGuard)
@Roles('owner', 'admin', 'practitioner')
export class RecordingsController {
  constructor(
    private readonly recordings: RecordingsService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  list(
    @CurrentOrg() org: OrgContext,
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
  ) {
    return this.recordings.list(org, sessionId);
  }

  @Post()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @UseInterceptors(
    FileInterceptor('audio', {
      storage: memoryStorage(),
      limits: { fileSize: MAX_BYTES, files: 1 },
    }),
  )
  async upload(
    @CurrentOrg() org: OrgContext,
    @CurrentUser() user: AuthUser,
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
    @UploadedFile() file: Express.Multer.File | undefined,
    @Body(new ZodPipe(uploadFieldsSchema)) body: { durationMs?: number },
    @Req() req: Request,
  ) {
    const created = await this.recordings.upload(
      org,
      user.id,
      sessionId,
      file,
      body.durationMs,
    );
    await this.log('recording.upload', created.id, org, user, req, {
      sessionId,
      sizeBytes: created.sizeBytes,
      mimeType: created.mimeType,
    });
    return created;
  }

  @Get(':id/audio')
  async audio(
    @CurrentOrg() org: OrgContext,
    @CurrentUser() user: AuthUser,
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: Request,
  ) {
    const { data, mimeType } = await this.recordings.audio(org, sessionId, id);
    // Listening to a patient's voice is an access to health data: trace it.
    await this.log('recording.listen', id, org, user, req, { sessionId });
    return new StreamableFile(data, {
      type: mimeType,
      length: data.length,
      disposition: 'inline',
    });
  }

  @Post(':id/transcribe')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async transcribe(
    @CurrentOrg() org: OrgContext,
    @CurrentUser() user: AuthUser,
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: Request,
  ) {
    const rec = await this.recordings.retranscribe(org, user.id, sessionId, id);
    await this.log('recording.transcribe', id, org, user, req, { sessionId });
    return rec;
  }

  @Put(':id/transcript')
  async updateTranscript(
    @CurrentOrg() org: OrgContext,
    @CurrentUser() user: AuthUser,
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(updateTranscriptSchema)) body: UpdateTranscriptInput,
    @Req() req: Request,
  ) {
    const rec = await this.recordings.updateTranscript(
      org,
      sessionId,
      id,
      body,
    );
    await this.log('transcript.update', id, org, user, req, {
      sessionId,
      segments: body.segments.length,
    });
    return rec;
  }

  @Delete(':id/audio')
  async deleteAudio(
    @CurrentOrg() org: OrgContext,
    @CurrentUser() user: AuthUser,
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: Request,
  ) {
    const rec = await this.recordings.deleteAudio(org, sessionId, id);
    await this.log('recording.audio_delete', id, org, user, req, { sessionId });
    return rec;
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(
    @CurrentOrg() org: OrgContext,
    @CurrentUser() user: AuthUser,
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: Request,
  ) {
    await this.recordings.remove(org, sessionId, id);
    await this.log('recording.delete', id, org, user, req, { sessionId });
  }

  private log(
    action: string,
    id: string,
    org: OrgContext,
    user: AuthUser,
    req: Request,
    metadata?: Record<string, unknown>,
  ) {
    return this.audit.log({
      action,
      entityType: 'recording',
      entityId: id,
      organizationId: org.organizationId,
      userId: user.id,
      client: clientInfo(req),
      metadata,
    });
  }
}
