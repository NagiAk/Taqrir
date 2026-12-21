import Anthropic from '@anthropic-ai/sdk';
import {
  Injectable,
  Logger,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { z } from 'zod';
import type { Env } from '../config.js';
import {
  buildReportPrompt,
  buildStepPrompt,
  offlineStepText,
  renderAnswers,
  reportOutputSchema,
  stepOutputSchema,
  type ReportPromptInput,
} from '../reports/report-prompt.js';

export type DraftResult = {
  /** Text per report section key, still anonymized ([PRÉNOM] placeholders). */
  sections: Record<string, string>;
  provider: 'anthropic' | 'offline';
  model: string;
  inputTokens: number | null;
  outputTokens: number | null;
};

export class AiError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export type StepTextResult = Omit<DraftResult, 'sections'> & {
  paragraphs: string[];
};

const stepSchema = z.object({ paragraphs: z.array(z.string()) });
const draftSchema = z.object({
  sections: z.array(z.object({ key: z.string(), content: z.string() })),
});

@Injectable()
export class AiService {
  private readonly logger = new Logger(AiService.name);
  private readonly provider: 'anthropic' | 'offline';
  private readonly client: Anthropic | null;

  constructor(private readonly config: ConfigService<Env, true>) {
    const key = this.config.get('ANTHROPIC_API_KEY', { infer: true });
    this.provider =
      this.config.get('AI_PROVIDER', { infer: true }) ??
      (key ? 'anthropic' : 'offline');
    // Retries (429 / 5xx / network) are handled by the SDK itself.
    this.client =
      this.provider === 'anthropic'
        ? new Anthropic({ apiKey: key, maxRetries: 2, timeout: 180_000 })
        : null;
    this.logger.log(
      `AI provider: ${this.provider}${this.client ? ` (${this.config.get('AI_MODEL', { infer: true })})` : ''}`,
    );
  }

  get providerName() {
    return this.provider;
  }

  async draftReport(
    input: ReportPromptInput,
    plain = false,
  ): Promise<DraftResult> {
    return this.client && !plain
      ? this.draftWithClaude(this.client, input)
      : this.draftOffline(input);
  }

  private async draftWithClaude(
    client: Anthropic,
    input: ReportPromptInput,
  ): Promise<DraftResult> {
    const { system, user, sections } = buildReportPrompt(input);
    const keys = sections.map((s) => s.key);

    const response = await this.call(
      client,
      system,
      user,
      reportOutputSchema(keys),
      16000,
    );
    const text = response.content
      .flatMap((b) => (b.type === 'text' ? [b.text] : []))
      .join('');
    let parsed: z.infer<typeof draftSchema>;
    try {
      parsed = draftSchema.parse(JSON.parse(text));
    } catch {
      throw new AiError(
        'invalid_output',
        'The model returned an unreadable draft',
      );
    }
    const byKey = Object.fromEntries(
      parsed.sections
        .filter((s) => keys.includes(s.key))
        .map((s) => [s.key, s.content.trim()]),
    );
    return { sections: byKey, provider: 'anthropic', ...usage(response) };
  }

  async writeStep(
    input: ReportPromptInput & { stepKey: string },
  ): Promise<StepTextResult> {
    if (!this.client) {
      return {
        paragraphs: offlineStepText(input, input.stepKey),
        provider: 'offline',
        model: 'offline',
        inputTokens: null,
        outputTokens: null,
      };
    }
    const { system, user } = buildStepPrompt(input);
    const response = await this.call(
      this.client,
      system,
      user,
      stepOutputSchema,
      4000,
    );
    const text = response.content
      .flatMap((b) => (b.type === 'text' ? [b.text] : []))
      .join('');
    try {
      const paragraphs = stepSchema
        .parse(JSON.parse(text))
        .paragraphs.map((p) => p.trim())
        .filter(Boolean);
      return { paragraphs, provider: 'anthropic', ...usage(response) };
    } catch {
      throw new AiError('invalid_output', 'The model returned unreadable text');
    }
  }

  private async call(
    client: Anthropic,
    system: string,
    user: string,
    schema: Record<string, unknown>,
    maxTokens: number,
  ) {
    let response: Anthropic.Beta.BetaMessage;
    try {
      response = await client.beta.messages.create({
        model: this.config.get('AI_MODEL', { infer: true }),
        max_tokens: maxTokens,
        // If the model declines, the API retries on a fallback model in the same call.
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        system: [
          { type: 'text', text: system, cache_control: { type: 'ephemeral' } },
        ],
        messages: [{ role: 'user', content: user }],
        output_config: {
          effort: this.config.get('AI_EFFORT', { infer: true }),
          format: { type: 'json_schema', schema },
        },
      });
    } catch (err) {
      throw toAiError(err);
    }

    if (response.stop_reason === 'refusal')
      throw new AiError('refusal', 'The model declined to write this text');
    if (response.stop_reason === 'max_tokens')
      throw new AiError('max_tokens', 'The text was cut off');
    return response;
  }

  /**
   * Free text, streamed: `onText` gets each piece as it is written (still anonymized). If the
   * model declines partway, the server-side fallback continues on the same stream; if it still
   * ends in a refusal, AiError('refusal') is thrown and the caller discards what it showed.
   */
  async streamText(
    system: string,
    user: string,
    maxTokens: number,
    onText: (text: string) => void,
    signal?: AbortSignal,
  ): Promise<{
    provider: 'anthropic';
    model: string;
    inputTokens: number;
    outputTokens: number;
  }> {
    if (!this.client) throw new AiError('offline', 'No AI provider configured');
    let message: Anthropic.Beta.BetaMessage;
    try {
      const stream = this.client.beta.messages.stream(
        {
          model: this.config.get('AI_MODEL', { infer: true }),
          max_tokens: maxTokens,
          betas: ['server-side-fallback-2026-07-01'],
          fallbacks: 'default',
          system: [
            {
              type: 'text',
              text: system,
              cache_control: { type: 'ephemeral' },
            },
          ],
          messages: [{ role: 'user', content: user }],
          output_config: {
            effort: this.config.get('AI_EFFORT', { infer: true }),
          },
        },
        { signal },
      );
      stream.on('text', (delta) => onText(delta));
      message = await stream.finalMessage();
    } catch (err) {
      throw toAiError(err);
    }
    if (message.stop_reason === 'refusal')
      throw new AiError('refusal', 'The model declined to write this text');
    if (message.stop_reason === 'max_tokens')
      throw new AiError('max_tokens', 'The text was cut off');
    return { provider: 'anthropic', ...usage(message) } as {
      provider: 'anthropic';
      model: string;
      inputTokens: number;
      outputTokens: number;
    };
  }

  async structured<T>(
    system: string,
    user: string,
    schema: Record<string, unknown>,
    maxTokens: number,
    parse: (json: unknown) => T,
  ) {
    if (!this.client) throw new AiError('offline', 'No AI provider configured');
    const response = await this.call(
      this.client,
      system,
      user,
      schema,
      maxTokens,
    );
    const text = response.content
      .flatMap((b) => (b.type === 'text' ? [b.text] : []))
      .join('');
    try {
      return {
        value: parse(JSON.parse(text)),
        provider: 'anthropic' as const,
        ...usage(response),
      };
    } catch {
      throw new AiError(
        'invalid_output',
        'The model returned an unreadable answer',
      );
    }
  }

  private draftOffline(input: ReportPromptInput): DraftResult {
    const rendered = renderAnswers(input);
    const sections: Record<string, string> = {};
    for (const key of input.definition.report.sections) {
      const block =
        rendered.split('\n\n').find((b) => b.includes(`[${key}]`)) ?? '';
      const notes = block
        .split('\n')
        .slice(1)
        .filter((l) => l.startsWith('- '))
        .map((l) => l.slice(2));
      sections[key] = notes.length
        ? `[Brouillon sans IA — à rédiger] ${notes.join(' ; ')}.`
        : '[À compléter : aucune note dans cette section.]';
    }
    return {
      sections,
      provider: 'offline',
      model: 'offline',
      inputTokens: null,
      outputTokens: null,
    };
  }
}

export function aiHttpError(err: AiError) {
  if (
    err.code === 'rate_limited' ||
    err.code === 'network' ||
    err.code.startsWith('http_5')
  ) {
    return new ServiceUnavailableException({
      message:
        'Le service d’IA est momentanément indisponible. Réessayez dans un instant.',
      code: `ai_${err.code}`,
    });
  }
  return new UnprocessableEntityException({
    message:
      err.code === 'refusal'
        ? 'L’IA n’a pas pu rédiger ce brouillon. Vous pouvez partir d’un compte rendu vierge.'
        : 'La génération du brouillon a échoué. Réessayez ou partez d’un compte rendu vierge.',
    code: `ai_${err.code}`,
  });
}

function toAiError(err: unknown): AiError {
  if (err instanceof AiError) return err;
  if (err instanceof Anthropic.APIUserAbortError)
    return new AiError('aborted', 'Request cancelled');
  if (err instanceof Anthropic.RateLimitError)
    return new AiError('rate_limited', 'AI provider rate limit');
  if (
    err instanceof Anthropic.AuthenticationError ||
    err instanceof Anthropic.PermissionDeniedError
  ) {
    return new AiError('auth', 'AI provider rejected the credentials');
  }
  if (err instanceof Anthropic.BadRequestError)
    return new AiError('bad_request', err.message);
  if (err instanceof Anthropic.APIError)
    return new AiError(`http_${err.status ?? 'error'}`, err.message);
  return new AiError(
    'network',
    err instanceof Error ? err.message : 'AI request failed',
  );
}

function usage(response: Anthropic.Beta.BetaMessage) {
  return {
    model: response.model,
    inputTokens:
      response.usage.input_tokens +
      (response.usage.cache_read_input_tokens ?? 0) +
      (response.usage.cache_creation_input_tokens ?? 0),
    outputTokens: response.usage.output_tokens,
  };
}
