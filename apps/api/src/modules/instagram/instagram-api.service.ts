import { Injectable } from '@nestjs/common';

const BASE_URL = 'https://graph.instagram.com';
const API_VERSION = 'v26.0';
const TIMEOUT_MS = 20_000;

/** The token was revoked or has expired: only connecting again helps. */
const AUTH_CODES = [102, 190];
/** Missing permission, or too many calls: nothing wrong with the one object asked for. */
const ACCOUNT_WIDE_CODES = [...AUTH_CODES, 4, 10, 17, 32, 200, 613];

export class InstagramApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: number,
  ) {
    super(code ? `${message} (#${code})` : message);
  }

  /** This one message or conversation can't be read; others still can. */
  get isAboutOneObject(): boolean {
    return (
      this.status >= 400 &&
      this.status < 500 &&
      this.status !== 429 &&
      !ACCOUNT_WIDE_CODES.includes(this.code)
    );
  }
}

export type IgProfile = { igUserId: string; username: string };
export type IgConversationRef = { id: string; updatedAt: Date };
export type IgMessageRef = { id: string; createdAt: Date };
export type IgPerson = { id: string; username?: string };
export type IgMessage = {
  id: string;
  createdAt: Date;
  from?: IgPerson;
  to: IgPerson[];
  text: string | null;
};

type Json = Record<string, unknown>;

const str = (value: unknown): string =>
  typeof value === 'string' || typeof value === 'number' ? `${value}` : '';

/** Instagram sends ISO times in some places and Unix seconds in others. */
function toDate(value: unknown): Date {
  const raw = str(value);
  return new Date(/^\d+$/.test(raw) ? Number(raw) * 1000 : raw);
}

/**
 * The parts of the Instagram API with Instagram Login that Direct needs.
 * https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-instagram-login/conversations-api
 */
@Injectable()
export class InstagramApiService {
  async getProfile(token: string): Promise<IgProfile> {
    const body = await this.get(`${API_VERSION}/me`, token, {
      fields: 'user_id,username',
    });
    return {
      igUserId: str(body.user_id),
      username: str(body.username),
    };
  }

  /** Conversations active since `since`, newest first. */
  async listConversations(
    token: string,
    since: Date,
  ): Promise<IgConversationRef[]> {
    const found: IgConversationRef[] = [];
    let after: string | undefined;
    do {
      const body = await this.get(`${API_VERSION}/me/conversations`, token, {
        platform: 'instagram',
        fields: 'id,updated_time',
        ...(after ? { after } : {}),
      });
      const page = ((body.data as Json[]) ?? []).map((c) => ({
        id: str(c.id),
        updatedAt: toDate(c.updated_time),
      }));
      const recent = page.filter((c) => c.updatedAt >= since);
      found.push(...recent);
      const paging = body.paging as
        { next?: string; cursors?: { after?: string } } | undefined;
      after =
        paging?.next && page.length > 0 && recent.length === page.length
          ? paging.cursors?.after
          : undefined;
    } while (after);
    return found;
  }

  async listMessages(
    token: string,
    conversationId: string,
  ): Promise<IgMessageRef[]> {
    const body = await this.get(`${API_VERSION}/${conversationId}`, token, {
      fields: 'messages',
    });
    const messages = body.messages as { data?: Json[] } | undefined;
    return (messages?.data ?? []).map((m) => ({
      id: str(m.id),
      createdAt: toDate(m.created_time),
    }));
  }

  async getMessage(token: string, messageId: string): Promise<IgMessage> {
    const body = await this.get(`${API_VERSION}/${messageId}`, token, {
      fields: 'id,created_time,from,to,message',
    });
    return {
      id: str(body.id),
      createdAt: toDate(body.created_time),
      from: body.from as IgPerson | undefined,
      to: (body.to as { data?: IgPerson[] } | undefined)?.data ?? [],
      text: (body.message as string) || null,
    };
  }

  async sendText(
    token: string,
    recipientId: string,
    text: string,
  ): Promise<{ messageId: string }> {
    const body = await this.request(`${API_VERSION}/me/messages`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        recipient: { id: recipientId },
        message: { text },
      }),
    });
    return { messageId: str(body.message_id) };
  }

  /** Works on a token at least 24 hours old that hasn't expired yet. */
  async refreshToken(
    token: string,
  ): Promise<{ accessToken: string; expiresInSeconds: number }> {
    const body = await this.get('refresh_access_token', token, {
      grant_type: 'ig_refresh_token',
    });
    return {
      accessToken: str(body.access_token),
      expiresInSeconds: Number(body.expires_in),
    };
  }

  private get(path: string, token: string, params: Record<string, string>) {
    const query = new URLSearchParams({ ...params, access_token: token });
    return this.request(`${path}?${query.toString()}`);
  }

  // Errors never carry the URL: it has the token in it.
  private async request(path: string, init?: RequestInit): Promise<Json> {
    let response: Response;
    try {
      response = await fetch(`${BASE_URL}/${path}`, {
        ...init,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      throw new InstagramApiError('Instagram could not be reached', 0);
    }
    const body = (await response.json().catch(() => ({}))) as Json;
    if (!response.ok) {
      const error = body.error as
        { message?: string; code?: number } | undefined;
      throw new InstagramApiError(
        error?.message ?? `Instagram answered with status ${response.status}`,
        response.status,
        error?.code,
      );
    }
    return body;
  }
}
