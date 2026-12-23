import { PrismaService } from '@/database/prisma.service';
import {
  IgMessage,
  InstagramApiError,
  InstagramApiService,
} from '@/modules/instagram/instagram-api.service';
import { InstagramSyncService } from '@/modules/instagram/instagram-sync.service';
import {
  LeadAgentService,
  LeadDetails,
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
  unanswered: boolean;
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

  const agentReads = (details: Partial<LeadDetails>) =>
    jest.spyOn(agent, 'read').mockResolvedValue({ ...NOTHING, ...details });

  const sync = async () => {
    const account = await prisma.instagramAccount.findUniqueOrThrow({
      where: { id: accountId },
    });
    await app.get(InstagramSyncService).syncAccount(account);
  };
  const inboxNews = () =>
    prisma.notification.findMany({
      where: { templateKey: 'instagramInbox' },
      select: { userId: true, isRead: true },
    });
  const rows = async (reader = admin, filter?: string) =>
    (
      (
        await reader
          .get(
            `/api/instagram/conversations${filter ? `?filter=${filter}` : ''}`,
          )
          .expect(200)
      ).body as { items: Row[] }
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

  it('lists every conversation, history too, and makes no lead of any', async () => {
    write('c-old', 'old.friend', 'С днём рождения!').createdAt = new Date(
      Date.now() - 5 * 24 * 3600_000,
    );
    await sync();
    expect(await inboxNews()).toEqual([]); // history is not news

    write('c-buyer', 'aigul', 'Здравствуйте, сколько стоит 2-комнатная?');
    write('c-spam', 'smm.pro', 'Продвижение в Instagram, недорого');
    write('c-done', 'bakyt', 'Спасибо!').createdAt = new Date(
      Date.now() - 60_000,
    );
    write('c-done', 'bakyt', 'Обращайтесь', true);
    const read = jest.spyOn(agent, 'read');
    await sync();
    expect((await rows()).map((r) => r.username).sort()).toEqual([
      'aigul',
      'bakyt',
      'old.friend',
      'smm.pro',
    ]);
    expect((await rows()).every((r) => r.lead === null)).toBe(true);
    // Nothing goes to the agent until someone asks.
    expect(read).not.toHaveBeenCalled();

    expect((await row('bakyt')).unanswered).toBe(false);
    expect((await row('aigul')).unanswered).toBe(true);
    const waiting = await rows(admin, 'UNANSWERED');
    expect(waiting.map((r) => r.username)).not.toContain('bakyt');
    expect(waiting.map((r) => r.username)).toContain('aigul');

    // One notification for the whole inbox, to those who can open it.
    const told = (await inboxNews()).map((n) => n.userId);
    expect(told).toContain(ALPHA.users.admin.id);
    expect(told).not.toContain(ALPHA.users.manager.id);
    expect(new Set(told).size).toBe(told.length);
  });

  it('keeps private chats from managers and other companies', async () => {
    const url = `/api/instagram/conversations/${(await row('smm.pro')).id}`;
    await manager.get(url).expect(404);
    await manager.get('/api/instagram/conversations').expect(403);
    await manager.post(`${url}/lead-draft`).expect(403);
    await beta.get(url).expect(404);
    await beta.post(`${url}/lead-draft`).expect(404);
    await beta.post(`${url}/lead`).send({ fullName: 'Чужой' }).expect(404);
    expect(await rows(beta)).toEqual([]);
  });

  it('fills in the form from the chat, saving nothing', async () => {
    const { id } = await row('aigul');
    const url = `/api/instagram/conversations/${id}/lead-draft`;
    const read = agentReads({ rooms: 2, summary: 'Ищет 2-комнатную.' });
    const res = await admin.post(url).expect(201);
    expect(res.body).toMatchObject({
      agent: 'filled',
      fullName: '@aigul',
      phone: null,
      rooms: 2,
      comment: 'Ищет 2-комнатную.',
      source: 'Instagram',
      managerId: ALPHA.users.manager.id,
    });
    expect(read.mock.calls[0][0].messages).toEqual([
      { fromClient: true, text: 'Здравствуйте, сколько стоит 2-комнатная?' },
    ]);
    expect((await row('aigul')).lead).toBeNull();

    // The form opens without the agent too.
    read.mockRejectedValueOnce(new Error('down'));
    const failed = await admin.post(url).expect(201);
    expect(failed.body).toMatchObject({ agent: 'failed', fullName: '@aigul' });
  });

  it('saves the lead as the person left the form', async () => {
    const { id } = await row('aigul');
    const url = `/api/instagram/conversations/${id}/lead`;
    await admin.post(url).send({}).expect(400);
    await admin
      .post(url)
      .send({
        fullName: 'Айгуль',
        rooms: 3,
        source: 'Instagram',
        managerId: ALPHA.users.manager.id,
      })
      .expect(201);
    const lead = await leadOf('aigul');
    expect(lead).toMatchObject({
      fullName: 'Айгуль',
      phone: null,
      source: 'Instagram',
      rooms: 3,
      managerId: ALPHA.users.manager.id,
      branchId: ALPHA.branchId,
      instagramConversationId: id,
    });
    await manager.get(`/api/instagram/conversations/${id}`).expect(200);
    const withLead = await rows(admin, 'LEAD');
    expect(withLead.map((r) => r.username)).toEqual(['aigul']);
    const without = await rows(admin, 'NO_LEAD');
    expect(without.map((r) => r.username)).not.toContain('aigul');

    // One lead per conversation, and no client without a number.
    await admin.post(url).send({ fullName: 'Айгуль' }).expect(400);
    await admin.post(`/api/leads/${lead.id}/convert`).send({}).expect(400);
  });

  it('tells the manager of a lead about their next message', async () => {
    write('c-buyer', 'aigul', 'Мой номер 0555 111 222');
    await sync();
    const { lead } = await row('aigul');
    const told = await prisma.notification.findMany({
      where: { entityId: lead.id, templateKey: 'instagramMessage' },
    });
    expect(told.map((n) => n.userId)).toEqual([ALPHA.users.manager.id]);
  });

  it('warns about a phone that is a lead already', async () => {
    const { lead } = await row('aigul');
    await manager
      .patch(`/api/leads/${lead.id}`)
      .send({ phone: '0555 111 222' })
      .expect(200);
    const url = `/api/instagram/conversations/${(await row('bakyt')).id}/lead`;
    const body = { fullName: 'Бакыт', phone: '+996555111222' };
    await admin.post(url).send(body).expect(409);
    await admin
      .post(url)
      .send({ ...body, confirmDuplicate: true })
      .expect(201);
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
