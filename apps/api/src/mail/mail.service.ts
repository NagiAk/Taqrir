import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createTransport, type Transporter } from 'nodemailer';
import type { Env } from '../config.js';

export type MailMessage = {
  to: string;
  subject: string;
  text: string;
  html: string;
};

/**
 * Sends e-mail through SMTP (Mailpit locally, any provider in production).
 * - `log`: writes a one-line notice instead of sending (no SMTP configured).
 * - `memory`: keeps messages in `outbox` (tests).
 * Sending never throws: callers get `false` and decide what to tell the user.
 */
@Injectable()
export class MailService implements OnModuleInit {
  private readonly logger = new Logger('Mail');
  private transporter: Transporter | null = null;
  readonly mode: 'smtp' | 'log' | 'memory';
  readonly outbox: MailMessage[] = [];

  constructor(private readonly config: ConfigService<Env, true>) {
    this.mode =
      config.get('MAIL_TRANSPORT', { infer: true }) ??
      (config.get('SMTP_HOST', { infer: true }) ? 'smtp' : 'log');
  }

  onModuleInit() {
    if (this.mode === 'smtp') {
      const user = this.config.get('SMTP_USER', { infer: true });
      this.transporter = createTransport({
        host: this.config.get('SMTP_HOST', { infer: true }),
        port: this.config.get('SMTP_PORT', { infer: true }),
        secure: this.config.get('SMTP_SECURE', { infer: true }) === 'true',
        auth: user
          ? { user, pass: this.config.get('SMTP_PASS', { infer: true }) }
          : undefined,
      });
    }
    this.logger.log(`Mail transport: ${this.mode}`);
  }

  async send(message: MailMessage): Promise<boolean> {
    if (this.mode === 'memory') {
      this.outbox.push(message);
      return true;
    }
    if (this.mode === 'log' || !this.transporter) {
      // Never log the body: it holds one-time links.
      this.logger.warn(`Not sent (no SMTP configured): "${message.subject}"`);
      return false;
    }
    try {
      await this.transporter.sendMail({
        from: this.config.get('MAIL_FROM', { infer: true }),
        ...message,
      });
      return true;
    } catch (err) {
      this.logger.error(
        `Sending "${message.subject}" failed: ${(err as Error).message}`,
      );
      return false;
    }
  }
}
