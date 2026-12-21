import type { OrgContext } from '../common/types.js';
import { Inject, Injectable } from '@nestjs/common';
import { AiError, aiHttpError, AiService } from '../ai/ai.service.js';
import { DB, type Db } from '../db/db.module.js';
import { aiGenerations } from '../db/schema.js';
import { anonymizeText } from '../reports/anonymize.js';
import {
  buildBuilderPrompt,
  builderOutputSchema,
  offlineTemplate,
  parseBuilderOutput,
  toDefinition,
  type GenerateTemplateInput,
} from './template-builder.js';

@Injectable()
export class TemplateBuilderService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly ai: AiService,
  ) {}

  async generate(
    org: OrgContext,
    userId: string,
    input: GenerateTemplateInput,
  ) {
    if (this.ai.providerName !== 'anthropic' || org.demo)
      return {
        ...toDefinition(offlineTemplate(input)),
        source: 'plain' as const,
      };

    // Practitioners are asked to remove names from a pasted report; phones and e-mails go anyway.
    const scrubbed = {
      ...input,
      example: input.example
        ? anonymizeText(input.example, {
            firstName: '',
            lastName: '',
            relatives: [],
          })
        : undefined,
    };
    const { system, user } = buildBuilderPrompt(scrubbed);
    const started = Date.now();
    try {
      const result = await this.ai.structured(
        system,
        user,
        builderOutputSchema,
        16_000,
        (json) => toDefinition(parseBuilderOutput(json)),
      );
      await this.log(org, userId, {
        provider: result.provider,
        model: result.model,
        inputTokens: result.inputTokens,
        outputTokens: result.outputTokens,
        latencyMs: Date.now() - started,
      });
      return { ...result.value, source: 'ai' as const };
    } catch (err) {
      if (!(err instanceof AiError)) throw err;
      await this.log(org, userId, {
        provider: 'anthropic',
        model: 'unknown',
        inputTokens: null,
        outputTokens: null,
        latencyMs: Date.now() - started,
        errorCode: err.code,
      });
      throw aiHttpError(err);
    }
  }

  private log(
    org: OrgContext,
    userId: string,
    g: {
      provider: string;
      model: string;
      inputTokens: number | null;
      outputTokens: number | null;
      latencyMs: number;
      errorCode?: string;
    },
  ) {
    return this.db.insert(aiGenerations).values({
      organizationId: org.organizationId,
      userId,
      purpose: 'template_builder',
      provider: g.provider,
      model: g.model,
      inputTokens: g.inputTokens,
      outputTokens: g.outputTokens,
      latencyMs: g.latencyMs,
      anonymized: true,
      status: g.errorCode ? 'error' : 'success',
      errorCode: g.errorCode ?? null,
    });
  }
}
