import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
} from '@nestjs/common';
import * as webpush from 'web-push';
import type { Notification } from '@/generated/prisma/client';
import { AuthUser } from '@/common/types/auth-user.type';
import { getAllowedOrigins } from '@/config/env.config';
import { PrismaService } from '@/database/prisma.service';
import { DEFAULT_MAX_SESSION_DAYS } from '@/modules/auth/session-validation.service';
import { SavePushSubscriptionDto } from './dto/push-subscription.dto';

const DAY_MS = 24 * 60 * 60 * 1000;
const KEY_ID = 'default';

/** Devices one notification goes to at most, latest used first. */
const MAX_DEVICES = 10;
/** Undelivered for longer than this, a notification is old news. */
const TTL_SECONDS = 24 * 60 * 60;
/** Push services take 4096 bytes, encryption included. */
const MAX_PAYLOAD_BYTES = 3500;
const SEND_TIMEOUT_MS = 10_000;

/**
 * The push services browsers use. The address comes from the client and this
 * server then posts to it, so anything else (an address on the office
 * network, say) is refused.
 */
const PUSH_HOSTS = [
  /^fcm\.googleapis\.com$/, // Chrome, Edge on Android, Samsung Internet
  /\.push\.apple\.com$/, // Safari and iPhone home-screen apps
  /\.push\.services\.mozilla\.com$/, // Firefox
  /\.notify\.windows\.com$/, // Edge on Windows
];

export function isPushServiceUrl(value: string): boolean {
  if (!URL.canParse(value)) return false;
  const url = new URL(value);
  return (
    url.protocol === 'https:' &&
    url.port === '' &&
    PUSH_HOSTS.some((host) => host.test(url.hostname))
  );
}

/** Sends the bell's notifications to devices where the CRM isn't open. */
@Injectable()
export class PushService {
  private readonly logger = new Logger(PushService.name);
  private keys?: Promise<webpush.VapidKeys>;

  constructor(private readonly prisma: PrismaService) {}

  /** The server's key pair, made the first time anyone asks for it. */
  getKeys(): Promise<webpush.VapidKeys> {
    this.keys ??= this.loadKeys().catch((error: unknown) => {
      this.keys = undefined;
      throw error;
    });
    return this.keys;
  }

  private async loadKeys(): Promise<webpush.VapidKeys> {
    const where = { id: KEY_ID };
    const stored = await this.prisma.pushKey.findUnique({ where });
    if (stored) return stored;

    // Two first requests at once: whichever is stored first wins.
    await this.prisma.pushKey.createMany({
      data: [{ id: KEY_ID, ...webpush.generateVAPIDKeys() }],
      skipDuplicates: true,
    });
    return this.prisma.pushKey.findUniqueOrThrow({ where });
  }

  async subscribe(user: AuthUser, dto: SavePushSubscriptionDto) {
    // A platform admin viewing the app as someone else must not start
    // receiving that person's notifications.
    if (user.impersonation) {
      throw new ForbiddenException(
        'Notifications cannot be turned on while viewing as another user',
      );
    }
    if (!isPushServiceUrl(dto.endpoint)) {
      throw new BadRequestException('Unknown push service');
    }

    const data = {
      userId: user.id,
      p256dh: dto.keys.p256dh,
      auth: dto.keys.auth,
      language: dto.language,
      lastSeenAt: new Date(),
    };
    await this.prisma.pushSubscription.upsert({
      where: { endpoint: dto.endpoint },
      create: { endpoint: dto.endpoint, ...data },
      update: data,
    });
  }

  async unsubscribe(user: AuthUser, endpoint: string) {
    await this.prisma.pushSubscription.deleteMany({
      where: { endpoint, userId: user.id },
    });
  }

  /** Never rejects: the notification is in the bell whatever happens here. */
  async send(notification: Notification): Promise<void> {
    try {
      const user = await this.prisma.user.findUnique({
        where: { id: notification.userId },
        select: {
          isActive: true,
          sessionsValidFrom: true,
          company: {
            select: { currency: true, suspendedAt: true, deletedAt: true },
          },
          pushSubscriptions: {
            orderBy: { lastSeenAt: 'desc' },
            take: MAX_DEVICES,
          },
        },
      });

      // The same people who could open the CRM right now: see
      // SessionValidationService.
      if (!user?.isActive) return;
      if (user.company?.suspendedAt || user.company?.deletedAt) return;
      const signedInSince = Math.max(
        user.sessionsValidFrom.getTime(),
        Date.now() - maxSessionDays() * DAY_MS,
      );
      const devices = user.pushSubscriptions.filter(
        (device) => device.lastSeenAt.getTime() >= signedInSince,
      );
      if (devices.length === 0) return;

      const vapidDetails = {
        subject: contactAddress(),
        ...pick(await this.getKeys()),
      };
      await Promise.all(
        devices.map(async (device) => {
          try {
            await webpush.sendNotification(
              {
                endpoint: device.endpoint,
                keys: { p256dh: device.p256dh, auth: device.auth },
              },
              pushPayload(notification, {
                language: device.language,
                currency: user.company?.currency ?? null,
              }),
              {
                vapidDetails,
                TTL: TTL_SECONDS,
                urgency: 'high',
                timeout: SEND_TIMEOUT_MS,
              },
            );
          } catch (error) {
            await this.handleFailure(device.id, error);
          }
        }),
      );
    } catch (error) {
      this.logger.error(
        `Could not push notification ${notification.id}`,
        error instanceof Error ? error.stack : String(error),
      );
    }
  }

  private async handleFailure(subscriptionId: string, error: unknown) {
    const status =
      error instanceof webpush.WebPushError ? error.statusCode : undefined;
    // The app was removed or notifications were turned off on the device.
    if (status === 404 || status === 410) {
      await this.prisma.pushSubscription.deleteMany({
        where: { id: subscriptionId },
      });
      return;
    }
    this.logger.warn(
      `Push to device ${subscriptionId} failed: ${status ?? ''} ${(error as Error).message}`,
    );
  }
}

/**
 * What the web app's service worker (apps/web/src/sw) receives. It fills in
 * the translation itself, exactly as the bell does.
 */
export function pushPayload(
  n: Notification,
  reader: { language: string; currency: string | null },
): string {
  const base = {
    id: n.id,
    title: n.title,
    message: n.message,
    entityType: n.entityType,
    entityId: n.entityId,
    companyId: n.companyId,
    ...reader,
  };
  const full = JSON.stringify({
    ...base,
    templateKey: n.templateKey,
    params: n.params,
  });
  if (Buffer.byteLength(full) <= MAX_PAYLOAD_BYTES) return full;

  // Someone typed a very long reason or title: the plain text, cut short.
  return JSON.stringify({
    ...base,
    title: n.title.slice(0, 200),
    message: n.message?.slice(0, 500) ?? null,
    templateKey: null,
    params: null,
  });
}

function pick({ publicKey, privateKey }: webpush.VapidKeys) {
  return { publicKey, privateKey };
}

function maxSessionDays() {
  return Number(process.env.MAX_SESSION_DAYS) || DEFAULT_MAX_SESSION_DAYS;
}

/** Push services want an https or mailto address for whoever is sending. */
function contactAddress() {
  return (
    getAllowedOrigins().find((origin) => origin.startsWith('https://')) ??
    'mailto:push@localhost'
  );
}
