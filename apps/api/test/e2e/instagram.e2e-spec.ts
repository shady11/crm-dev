import { PrismaService } from '@/database/prisma.service';
import {
  IgMessage,
  InstagramApiError,
  InstagramApiService,
} from '@/modules/instagram/instagram-api.service';
import { InstagramSyncService } from '@/modules/instagram/instagram-sync.service';
import { InstagramTriageService } from '@/modules/instagram/instagram-triage.service';
import {
  LeadAgentResult,
  LeadAgentService,
} from '@/modules/instagram/lead-agent.service';
import { ALPHA, BETA } from './fixtures';
import { as, createE2eApp, E2eApp, login } from './app';

const OURS = { id: 'ig-alpha', username: 'alpha.homes' };

const NOTHING = {
  fullName: null,
  phone: null,
  rooms: null,
  budget: null,
  financingType: null,
  projectId: null,
  summary: null,
};

type Row = {
  id: string;
  verdict: string;
  username: string;
  lead: { id: string } | null;
};
type LeadBody = {
  id: string;
  fullName: string;
  phone: string | null;
  source: string;
  rooms: number | null;
  managerId: string | null;
  branchId: string | null;
  instagramConversationId: string;
  lastContactAt: string | null;
};

/** Instagram and the agent are replaced; everything between them is real. */
describe('Instagram Direct (e2e)', () => {
  let app: E2eApp;
  let prisma: PrismaService;
  let api: InstagramApiService;
  let agent: LeadAgentService;
  let admin: ReturnType<typeof as>;
  let manager: ReturnType<typeof as>;
  let beta: ReturnType<typeof as>;
  let accountId: string;

  /** What Instagram holds: conversation id → its messages, oldest first. */
  const direct = new Map<string, IgMessage[]>();
  let nextId = 0;

  const write = (
    conversation: string,
    who: string,
    text: string | null,
    fromUs = false,
  ) => {
    const them = { id: `igsid-${who}`, username: who };
    const message = {
      id: `m${++nextId}`,
      createdAt: new Date(),
      from: fromUs ? OURS : them,
      to: [fromUs ? them : OURS],
      text,
    };
    direct.set(conversation, [...(direct.get(conversation) ?? []), message]);
    return message;
  };

  const verdict = (
    v: LeadAgentResult['verdict'],
    details: Partial<LeadAgentResult['details']> = {},
  ) =>
    jest.spyOn(agent, 'read').mockResolvedValue({
      verdict: v,
      reason: `because ${v}`,
      details: { ...NOTHING, ...details },
    });

  /** One sync, then the agent's look without waiting out the delay. */
  const sync = async () => {
    const account = await prisma.instagramAccount.findUniqueOrThrow({
      where: { id: accountId },
    });
    await app.get(InstagramSyncService).syncAccount(account);
  };
  const look = async () => {
    const triage = app.get(InstagramTriageService);
    // The app's own timer may be at it already: wait until all are done.
    for (let i = 0; i < 50; i++) {
      // Waiting for its first look or a retry; not one being looked at now,
      // which is due in five minutes.
      await prisma.instagramConversation.updateMany({
        where: { triageDueAt: { lte: new Date(Date.now() + 2 * 60_000) } },
        data: { triageDueAt: new Date(0) },
      });
      await triage.runDue();
      const left = await prisma.instagramConversation.count({
        where: { triageDueAt: { lte: new Date(Date.now() + 5 * 60_000) } },
      });
      if (left === 0) return;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error('triage did not finish');
  };
  const rows = async (agentOf = admin) =>
    (
      (await agentOf.get('/api/instagram/conversations').expect(200)).body as {
        items: Row[];
      }
    ).items;
  const row = async (username: string) =>
    (await rows()).find((r) => r.username === username);
  const leadOf = async (username: string) => {
    const { lead } = await row(username);
    return (await admin.get(`/api/leads/${lead.id}`).expect(200))
      .body as LeadBody;
  };

  beforeAll(async () => {
    app = await createE2eApp();
    prisma = app.get(PrismaService);
    api = app.get(InstagramApiService);
    agent = app.get(LeadAgentService);
    app.get(InstagramSyncService).pauseMs = 0;
    // The minute timer stays out of it; the tests call syncAccount.
    jest
      .spyOn(app.get(InstagramSyncService), 'syncAll')
      .mockResolvedValue(undefined);
    jest.spyOn(agent, 'isConfigured').mockReturnValue(true);
    jest.spyOn(api, 'getProfile').mockResolvedValue({
      igUserId: OURS.id,
      username: OURS.username,
    });
    jest.spyOn(api, 'listConversations').mockImplementation((_, since) =>
      Promise.resolve(
        [...direct]
          .map(([id, list]) => ({
            id,
            updatedAt: list[list.length - 1].createdAt,
          }))
          .filter((c) => c.updatedAt >= since),
      ),
    );
    jest
      .spyOn(api, 'listMessages')
      .mockImplementation((_, id) =>
        Promise.resolve(
          direct.get(id).map((m) => ({ id: m.id, createdAt: m.createdAt })),
        ),
      );
    jest
      .spyOn(api, 'getMessage')
      .mockImplementation((_, id) =>
        Promise.resolve([...direct.values()].flat().find((m) => m.id === id)),
      );
    admin = as(app, await login(app, ALPHA.users.admin.email));
    manager = as(app, await login(app, ALPHA.users.manager.email));
    beta = as(app, await login(app, BETA.users.admin.email));
  });

  afterAll(async () => {
    await prisma.lead.deleteMany({ where: { source: 'Instagram' } });
    await app.close();
  });

  it('connects an account without ever giving the token back', async () => {
    await manager
      .post('/api/instagram/accounts')
      .send({ accessToken: 'IGAA-secret' })
      .expect(403);
    const res = await admin
      .post('/api/instagram/accounts')
      .send({ accessToken: 'IGAA-secret', managerId: ALPHA.users.manager.id })
      .expect(201);
    accountId = (res.body as { id: string }).id;
    // The manager's own branch, so they can see the leads they get.
    expect(res.body).toMatchObject({
      username: OURS.username,
      branch: { id: ALPHA.branchId },
      manager: { id: ALPHA.users.manager.id },
    });
    expect(JSON.stringify(res.body)).not.toContain('accessToken');
    const stored = await prisma.instagramAccount.findUniqueOrThrow({
      where: { id: accountId },
    });
    expect(stored.accessToken).not.toContain('IGAA-secret');

    await beta
      .post('/api/instagram/accounts')
      .send({ accessToken: 'IGAA-secret' })
      .expect(409);
  });

  it('makes a lead of an enquiry, and tells its manager', async () => {
    write('c-buyer', 'aigul', 'Здравствуйте, сколько стоит 2-комнатная?');
    verdict('LEAD', { rooms: 2, summary: 'Ищет 2-комнатную.' });
    await sync();
    await look();

    const lead = await leadOf('aigul');
    expect(lead).toMatchObject({
      fullName: '@aigul',
      phone: null,
      source: 'Instagram',
      rooms: 2,
      managerId: ALPHA.users.manager.id,
      branchId: ALPHA.branchId,
    });
    const told = await prisma.notification.findMany({
      where: { entityId: lead.id },
    });
    expect(told.map((n) => [n.userId, n.templateKey])).toEqual([
      [ALPHA.users.manager.id, 'instagramLead'],
    ]);
    // No number yet: it can't become a client.
    await admin.post(`/api/leads/${lead.id}/convert`).send({}).expect(400);
  });

  it('fills in the phone from a later message, on the same lead', async () => {
    const before = await leadOf('aigul');
    write('c-buyer', 'aigul', 'Мой номер 0555 111 222, Айгуль');
    verdict('LEAD', { fullName: 'Айгуль', phone: '+996555111222', rooms: 3 });
    await sync();
    await look();
    expect(await leadOf('aigul')).toMatchObject({
      id: before.id,
      fullName: 'Айгуль',
      phone: '+996555111222',
      rooms: 2, // was filled in already
    });
  });

  it('keeps an advert out of the leads until a person says otherwise', async () => {
    write('c-spam', 'smm.pro', 'Продвижение в Instagram, недорого');
    verdict('NOT_LEAD');
    await sync();
    await look();
    const spam = await row('smm.pro');
    expect(spam).toMatchObject({
      verdict: 'NOT_LEAD',
      verdictReason: 'because NOT_LEAD',
      lead: null,
    });
    // A private chat: not for a manager, nor for another company.
    const url = `/api/instagram/conversations/${spam.id}`;
    await manager.get(url).expect(404);
    await beta.get(url).expect(404);
    await manager.get('/api/instagram/conversations').expect(403);
    expect(await rows(beta)).toEqual([]);

    const first = await admin.post(`${url}/lead`).expect(201);
    const second = await admin.post(`${url}/lead`).expect(201);
    expect(second.body).toEqual(first.body);
    await manager.get(url).expect(200);
  });

  it('looks again at an unclear conversation when more is written', async () => {
    write('c-hello', 'bakyt', 'Салам');
    verdict('UNSURE');
    await sync();
    await look();
    expect(await row('bakyt')).toMatchObject({ verdict: 'UNSURE', lead: null });

    write('c-hello', 'bakyt', 'Батир канча турат?');
    verdict('LEAD');
    await sync();
    await look();
    expect((await row('bakyt')).lead).not.toBeNull();
  });

  it('makes a lead anyway when the agent keeps failing', async () => {
    write('c-down', 'nurlan', 'Есть рассрочка?');
    jest.spyOn(agent, 'read').mockRejectedValue(new Error('down'));
    await sync();
    await look(); // tries again until it gives up
    expect((await row('nurlan')).lead).not.toBeNull();
  });

  it('sends a reply once, however Instagram lists it back', async () => {
    const { id, lead } = await row('aigul');
    const send = jest
      .spyOn(api, 'sendText')
      .mockResolvedValue({ messageId: 'send-api-id' });
    await manager
      .post(`/api/instagram/conversations/${id}/messages`)
      .send({ text: 'Добрый день! Перезвоню.' })
      .expect(201);
    expect(send).toHaveBeenCalledWith(
      'IGAA-secret',
      'igsid-aigul',
      'Добрый день! Перезвоню.',
    );
    write('c-buyer', 'aigul', 'Добрый день! Перезвоню.', true);
    await sync();
    await sync();

    const chat = (
      await manager.get(`/api/instagram/conversations/${id}`).expect(200)
    ).body as { messages: { direction: string; sentBy: unknown }[] };
    const ours = chat.messages.filter((m) => m.direction === 'OUT');
    expect(ours).toHaveLength(1);
    expect(ours[0].sentBy).toMatchObject({ id: ALPHA.users.manager.id });

    expect((await leadOf('aigul')).lastContactAt).not.toBeNull();
    const task = await prisma.task.findFirstOrThrow({
      where: { leadId: lead.id, templateKey: 'instagramReply' },
    });
    expect(task.status).toBe('DONE');

    // Past the 24 hours Instagram allows, and past its length limit.
    await manager
      .post(`/api/instagram/conversations/${id}/messages`)
      .send({ text: 'я'.repeat(501) })
      .expect(400);
    await prisma.instagramConversation.update({
      where: { id },
      data: { lastInboundAt: new Date(Date.now() - 25 * 3600_000) },
    });
    await manager
      .post(`/api/instagram/conversations/${id}/messages`)
      .send({ text: 'Ещё актуально?' })
      .expect(400);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('shows why the sync stopped, and stops reading once disconnected', async () => {
    const list = jest
      .spyOn(api, 'listConversations')
      .mockRejectedValueOnce(
        new InstagramApiError('Session has expired', 400, 190),
      );
    await sync();
    const res = await admin.get('/api/instagram/accounts').expect(200);
    expect(res.body).toMatchObject({
      accounts: [{ lastError: 'Session has expired (#190)' }],
    });
    list.mockRestore();

    await admin.delete(`/api/instagram/accounts/${accountId}`).expect(200);
    const stored = await prisma.instagramAccount.findUniqueOrThrow({
      where: { id: accountId },
    });
    expect(stored.accessToken).toBeNull();
    // The conversations stay readable.
    expect((await rows()).length).toBeGreaterThan(0);
  });
});
