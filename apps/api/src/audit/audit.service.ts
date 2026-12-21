import { Inject, Injectable, Logger } from '@nestjs/common';
import { DB, type Db } from '../db/db.module.js';
import { auditLogs } from '../db/schema.js';
import type { ClientInfo } from '../common/types.js';
import { requestContext } from '../common/request-context.js';

export type AuditEntry = {
  action: string;
  entityType: string;
  entityId?: string | null;
  userId?: string | null;
  organizationId?: string | null;
  client?: ClientInfo;
  metadata?: Record<string, unknown>;
};

@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);

  constructor(@Inject(DB) private readonly db: Db) {}

  async log(entry: AuditEntry): Promise<void> {
    try {
      await this.db.insert(auditLogs).values({
        action: entry.action,
        entityType: entry.entityType,
        entityId: entry.entityId ?? null,
        userId: entry.userId ?? null,
        organizationId: entry.organizationId ?? null,
        ip: entry.client?.ip ?? null,
        userAgent: entry.client?.userAgent ?? null,
        metadata: entry.metadata ?? null,
        // Whatever the caller wrote, an action taken during support access names the admin.
        impersonatorId: requestContext.getStore()?.impersonatorId ?? null,
      });
    } catch (err) {
      // Never break the user's request because the audit write failed, but make it loud.
      this.logger.error(`Audit write failed for ${entry.action}`, err as Error);
    }
  }
}
