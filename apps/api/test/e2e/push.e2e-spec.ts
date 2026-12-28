import { PrismaService } from '@/database/prisma.service';
import { as, createE2eApp, E2eApp, http, login } from './app';
import { ALPHA } from './fixtures';

const URL = '/api/notifications/push';
const endpoint = 'https://web.push.apple.com/e2e-device';
const subscription = {
  endpoint,
  keys: { p256dh: 'cDI1NmRo', auth: 'YXV0aA' },
  language: 'ru',
};

describe('Push notifications (e2e)', () => {
  let app: E2eApp;
  let db: PrismaService;
  let manager: ReturnType<typeof as>;
  let finance: ReturnType<typeof as>;

  const owners = async () =>
    (await db.pushSubscription.findMany({ where: { endpoint } })).map(
      (row) => row.userId,
    );

  beforeAll(async () => {
    app = await createE2eApp();
    db = app.get(PrismaService);
    manager = as(app, await login(app, ALPHA.users.manager.email));
    finance = as(app, await login(app, ALPHA.users.finance.email));
  });

  afterAll(async () => {
    await db.pushSubscription.deleteMany();
    await app.close();
  });

  it('gives everyone the same public key, and never the private one', async () => {
    await http(app).get(`${URL}/key`).expect(401);
    const [a, b] = await Promise.all([
      manager.get(`${URL}/key`).expect(200),
      finance.get(`${URL}/key`).expect(200),
    ]);
    expect(Object.keys(a.body as object)).toEqual(['publicKey']);
    expect(a.body).toEqual(b.body);
  });

  it('refuses a malformed or foreign subscription', async () => {
    const put = (body: object) =>
      manager.put(`${URL}/subscription`).send(body).expect(400);
    await put({ ...subscription, endpoint: 'https://example.com/x' });
    await put({ endpoint, language: 'ru' });
    await put({ ...subscription, language: 'xx' });
    expect(await owners()).toEqual([]);
  });

  it('follows a device through sign-ins by two people', async () => {
    const save = (agent: typeof manager) =>
      agent.put(`${URL}/subscription`).send(subscription).expect(204);
    const remove = (agent: typeof manager) =>
      agent.delete(`${URL}/subscription`).send({ endpoint }).expect(204);

    await save(manager);
    await save(manager);
    expect(await owners()).toEqual([ALPHA.users.manager.id]);

    await save(finance);
    expect(await owners()).toEqual([ALPHA.users.finance.id]);

    // No longer the manager's to remove.
    await remove(manager);
    expect(await owners()).toEqual([ALPHA.users.finance.id]);
    await remove(finance);
    expect(await owners()).toEqual([]);
  });
});
