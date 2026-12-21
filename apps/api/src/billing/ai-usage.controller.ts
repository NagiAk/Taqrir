import { Controller, Get, Inject, Query, UseGuards } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { count, eq, gte, max, sql, sum } from 'drizzle-orm';
import { z } from 'zod';
import { ZodPipe } from '../common/zod.pipe.js';
import type { Env } from '../config.js';
import { DB, type Db } from '../db/db.module.js';
import { aiGenerations, organizations } from '../db/schema.js';
import { PlatformAdminGuard } from './platform-admin.guard.js';

const usageQuery = z.object({
  days: z.coerce
    .number()
    .int()
    .refine((d) => [7, 30, 90, 365].includes(d))
    .default(30),
});

/**
 * AI use per clinic, for Taqrir staff: how many generations of each kind, tokens, and an
 * estimated cost at the configured prices (cache discounts not counted, so it errs high).
 */
@Controller('admin/ai-usage')
@UseGuards(PlatformAdminGuard)
export class AiUsageController {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly config: ConfigService<Env, true>,
  ) {}

  @Get()
  async usage(@Query(new ZodPipe(usageQuery)) query: { days: number }) {
    const since = new Date(Date.now() - query.days * 86_400_000);
    const rows = await this.db
      .select({
        organizationId: aiGenerations.organizationId,
        name: organizations.name,
        purpose: aiGenerations.purpose,
        calls: count(),
        errors: sum(
          sql<number>`case when ${aiGenerations.status} = 'error' then 1 else 0 end`,
        ),
        inputTokens: sum(aiGenerations.inputTokens),
        outputTokens: sum(aiGenerations.outputTokens),
        audioSeconds: sum(aiGenerations.audioSeconds),
        lastAt: max(aiGenerations.createdAt),
      })
      .from(aiGenerations)
      .innerJoin(
        organizations,
        eq(organizations.id, aiGenerations.organizationId),
      )
      .where(gte(aiGenerations.createdAt, since))
      .groupBy(
        aiGenerations.organizationId,
        organizations.name,
        aiGenerations.purpose,
      );

    const priceIn = this.config.get('AI_PRICE_INPUT_PER_MTOK', { infer: true });
    const priceOut = this.config.get('AI_PRICE_OUTPUT_PER_MTOK', {
      infer: true,
    });
    const cost = (input: number, output: number) =>
      Math.round(((input * priceIn + output * priceOut) / 1_000_000) * 100) /
      100;

    type Clinic = {
      organizationId: string;
      name: string;
      calls: number;
      errors: number;
      inputTokens: number;
      outputTokens: number;
      audioMinutes: number;
      costUsd: number;
      lastAt: Date | null;
      byPurpose: Record<string, number>;
    };
    const clinics = new Map<string, Clinic>();
    for (const r of rows) {
      const c = clinics.get(r.organizationId) ?? {
        organizationId: r.organizationId,
        name: r.name,
        calls: 0,
        errors: 0,
        inputTokens: 0,
        outputTokens: 0,
        audioMinutes: 0,
        costUsd: 0,
        lastAt: null,
        byPurpose: {},
      };
      c.calls += r.calls;
      c.errors += Number(r.errors ?? 0);
      c.inputTokens += Number(r.inputTokens ?? 0);
      c.outputTokens += Number(r.outputTokens ?? 0);
      c.audioMinutes += Math.round(Number(r.audioSeconds ?? 0) / 6) / 10;
      c.byPurpose[r.purpose] = (c.byPurpose[r.purpose] ?? 0) + r.calls;
      if (r.lastAt && (!c.lastAt || r.lastAt > c.lastAt)) c.lastAt = r.lastAt;
      clinics.set(r.organizationId, c);
    }
    const list = [...clinics.values()]
      .map((c) => ({ ...c, costUsd: cost(c.inputTokens, c.outputTokens) }))
      .sort((a, b) => b.costUsd - a.costUsd || b.calls - a.calls);
    const total = list.reduce(
      (t, c) => ({
        calls: t.calls + c.calls,
        errors: t.errors + c.errors,
        inputTokens: t.inputTokens + c.inputTokens,
        outputTokens: t.outputTokens + c.outputTokens,
      }),
      { calls: 0, errors: 0, inputTokens: 0, outputTokens: 0 },
    );
    return {
      days: query.days,
      prices: {
        inputPerMTok: priceIn,
        outputPerMTok: priceOut,
        currency: 'USD',
      },
      total: {
        ...total,
        costUsd: cost(total.inputTokens, total.outputTokens),
        clinics: list.length,
      },
      clinics: list,
    };
  }
}
