import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../config.js';
import { MailService } from '../mail/mail.service.js';

export type SmsMessage = { to: string; text: string };

/**
 * Sends text messages. No SMS provider is wired yet:
 * - `mail`: delivers each SMS as an e-mail (Mailpit locally), so codes can be read in development.
 * - `log`: writes a notice without the text (codes must never reach the logs).
 * - `memory`: keeps messages in `outbox` (tests).
 * Sending never throws: callers get `false`.
 */
@Injectable()
export class SmsService {
  private readonly logger = new Logger('Sms');
  readonly mode: 'mail' | 'log' | 'memory';
  readonly outbox: SmsMessage[] = [];

  constructor(
    config: ConfigService<Env, true>,
    private readonly mail: MailService,
  ) {
    this.mode =
      config.get('SMS_TRANSPORT', { infer: true }) ??
      (config.get('SMTP_HOST', { infer: true }) ? 'mail' : 'log');
    this.logger.log(`SMS transport: ${this.mode}`);
  }

  async send(message: SmsMessage): Promise<boolean> {
    if (this.mode === 'memory') {
      this.outbox.push(message);
      return true;
    }
    if (this.mode === 'mail') {
      const digits = message.to.replace(/\D/g, '');
      return this.mail.send({
        to: `sms-${digits}@sms.taqrir.test`,
        subject: `SMS → ${message.to}`,
        text: message.text,
        html: `<p style="font-family:monospace">${message.text.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</p>`,
      });
    }
    this.logger.warn(
      `SMS to ${mask(message.to)} not sent: no SMS provider configured`,
    );
    return false;
  }
}

/** +212612345678 → +212 6•• ••• •78 */
export function mask(phone: string) {
  return phone.length > 6
    ? `${phone.slice(0, 4)} ${phone[4]}•• ••• •${phone.slice(-2)}`
    : '•••';
}
