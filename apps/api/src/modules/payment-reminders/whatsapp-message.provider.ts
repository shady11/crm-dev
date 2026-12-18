import { Injectable, Logger } from '@nestjs/common';
import { OutboundChannel } from '@/generated/prisma/client';

import {
  MessageProvider,
  SendMessageParams,
  SendMessageResult,
} from './message-provider';
import { reminderLanguage } from './reminder-templates';
import {
  buildWhatsAppTemplateRequest,
  renderWhatsAppTemplate,
  whatsappLanguage,
} from './whatsapp-template-map';

export interface WhatsAppProviderConfig {
  accessToken: string;
  phoneNumberId: string;
  apiVersion: string;
}

interface GraphApiErrorBody {
  error?: {
    message?: string;
    code?: number;
    error_data?: { details?: string };
  };
}

interface GraphApiSuccessBody {
  messages?: { id: string }[];
}

/**
 * WhatsApp Business Platform via Meta's Cloud API. Business-initiated
 * messages (payment reminders are always business-initiated — the client
 * didn't message first) must use a pre-approved template; see
 * whatsapp-template-map.ts for what has to exist in Meta Business Manager
 * before a given reminder stage can actually send.
 */
@Injectable()
export class WhatsAppMessageProvider implements MessageProvider {
  private readonly logger = new Logger(WhatsAppMessageProvider.name);

  constructor(private readonly config: WhatsAppProviderConfig) {}

  supports(channel: OutboundChannel): boolean {
    return channel === OutboundChannel.WHATSAPP;
  }

  async send(params: SendMessageParams): Promise<SendMessageResult> {
    if (params.channel !== OutboundChannel.WHATSAPP) {
      throw new Error(
        `WhatsAppMessageProvider cannot send on channel ${params.channel}`,
      );
    }
    if (!params.templateKey || !params.context) {
      throw new Error(
        'WhatsApp requires templateKey/context — free-text sends are not supported by the Business Platform',
      );
    }

    const language = whatsappLanguage(
      params.language ?? reminderLanguage(undefined),
    );
    const body = buildWhatsAppTemplateRequest(
      params.to,
      params.templateKey,
      params.context,
      language,
    );

    const response = await fetch(
      `https://graph.facebook.com/${this.config.apiVersion}/${this.config.phoneNumberId}/messages`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.config.accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
      },
    );

    const json: unknown = await response.json();

    if (!response.ok) {
      // Meta's codes say what to fix: 132001 = template missing in this
      // language, 131030 = recipient not on a test number's allowed list,
      // 190 = access token expired.
      const error = (json as GraphApiErrorBody).error;
      const message = [
        error?.code !== undefined ? `#${error.code}` : undefined,
        error?.message ??
          `WhatsApp API request failed with status ${response.status}`,
        error?.error_data?.details,
      ]
        .filter(Boolean)
        .join(' ');
      throw new Error(message);
    }

    const messageId = (json as GraphApiSuccessBody).messages?.[0]?.id;
    this.logger.log(
      `Sent WhatsApp template ${params.templateKey} to ${params.to} (messageId=${messageId})`,
    );
    return {
      providerMessageId: messageId,
      renderedBody: renderWhatsAppTemplate(
        params.templateKey,
        language,
        params.context,
      ),
    };
  }
}
