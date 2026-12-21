import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../config.js';
import { mask, SmsService } from '../sms/sms.service.js';
import { reminderText, type reminderParts } from './reminder.js';

export type Channel = 'sms' | 'whatsapp';

/**
 * Appointment reminders. WhatsApp (Meta Cloud API) when configured, with a message template
 * approved in Meta's WhatsApp Manager; SMS otherwise, or when WhatsApp refuses the number.
 */
@Injectable()
export class MessagingService {
  private readonly logger = new Logger('Messaging');
  private readonly whatsapp: {
    token: string;
    phoneNumberId: string;
    template: string;
    apiVersion: string;
  } | null;

  constructor(
    config: ConfigService<Env, true>,
    private readonly sms: SmsService,
  ) {
    const token = config.get('WHATSAPP_TOKEN', { infer: true });
    const phoneNumberId = config.get('WHATSAPP_PHONE_NUMBER_ID', {
      infer: true,
    });
    this.whatsapp =
      token && phoneNumberId
        ? {
            token,
            phoneNumberId,
            template: config.get('WHATSAPP_TEMPLATE', { infer: true }),
            apiVersion: config.get('WHATSAPP_API_VERSION', { infer: true }),
          }
        : null;
  }

  get channel(): Channel {
    return this.whatsapp ? 'whatsapp' : 'sms';
  }

  async sendReminder(
    to: string,
    parts: ReturnType<typeof reminderParts>,
  ): Promise<Channel | null> {
    if (this.whatsapp && (await this.sendWhatsApp(to, parts)))
      return 'whatsapp';
    return (await this.sms.send({ to, text: reminderText(parts) }))
      ? 'sms'
      : null;
  }

  private async sendWhatsApp(
    to: string,
    p: ReturnType<typeof reminderParts>,
  ): Promise<boolean> {
    const wa = this.whatsapp!;
    try {
      const res = await fetch(
        `https://graph.facebook.com/${wa.apiVersion}/${wa.phoneNumberId}/messages`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${wa.token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            messaging_product: 'whatsapp',
            to: to.replace(/^\+/, ''),
            type: 'template',
            template: {
              name: wa.template,
              language: { code: p.lang },
              // The template's {{1}}…{{4}}: first name, clinic, day, time.
              components: [
                {
                  type: 'body',
                  parameters: [p.firstName, p.clinic, p.date, p.time].map(
                    (text) => ({ type: 'text', text }),
                  ),
                },
              ],
            },
          }),
          signal: AbortSignal.timeout(15_000),
        },
      );
      if (res.ok) return true;
      this.logger.warn(
        `WhatsApp reminder to ${mask(to)} refused (${res.status}); falling back to SMS`,
      );
      return false;
    } catch (err) {
      this.logger.warn(
        `WhatsApp reminder to ${mask(to)} failed (${(err as Error).name}); falling back to SMS`,
      );
      return false;
    }
  }
}
