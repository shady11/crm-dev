import { Injectable } from '@nestjs/common';

import { OutboundChannel } from '@/generated/prisma/client';

import {
  MessageProvider,
  SendMessageParams,
  SendMessageResult,
} from './message-provider';

/**
 * Routes each channel to the first delegate that actually supports it.
 * supports() is true only for a channel a real gateway delivers on, so
 * SMTP can go live for EMAIL without pretending SMS/WhatsApp deliver when
 * no gateway has been chosen for them: OutboundMessageService hands those
 * to the manager. A send() nothing supports goes to the last delegate
 * (LoggingMessageProvider), which only logs it.
 */
@Injectable()
export class CompositeMessageProvider implements MessageProvider {
  constructor(private readonly delegates: MessageProvider[]) {}

  supports(channel: OutboundChannel): boolean {
    return this.delegates.some((delegate) => delegate.supports(channel));
  }

  send(params: SendMessageParams): Promise<SendMessageResult> {
    const delegate =
      this.delegates.find((d) => d.supports(params.channel)) ??
      this.delegates[this.delegates.length - 1];
    if (!delegate) {
      throw new Error(`No message provider supports channel ${params.channel}`);
    }
    return delegate.send(params);
  }
}
