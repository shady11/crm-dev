import * as bcrypt from 'bcrypt';
import { PrismaService } from '@/database/prisma.service';
import { as, createE2eApp, E2eApp, login } from './app';
import { ALPHA, BETA, PASSWORD } from './fixtures';

type Request = {
  id: string;
  status: string;
  awaitingSupport: boolean;
  messages: { body: string; fromSupport: boolean; authorName: string | null }[];
};
type List = { items: { id: string }[]; meta: { total: number } };
type Agent = ReturnType<typeof as>;

describe('Support (e2e)', () => {
  let app: E2eApp;
  let db: PrismaService;
  let operator: Agent;
  let admin: Agent;
  let manager: Agent;
  let finance: Agent;
  let beta: Agent;
  let id: string;

  const ids = async (agent: Agent, filter?: string) => {
    const res = await agent
      .get(`/api/support/requests${filter ? `?filter=${filter}` : ''}`)
      .expect(200);
    return (res.body as List).items.map((item) => item.id);
  };
  const told = (userId: string) =>
    db.notification
      .findMany({
        where: { userId, entityType: 'SUPPORT_REQUEST', entityId: id },
        orderBy: { createdAt: 'asc' },
      })
      .then((rows) => rows.map((row) => row.templateKey));

  beforeAll(async () => {
    app = await createE2eApp();
    db = app.get(PrismaService);
    const role = await db.role.findFirstOrThrow({
      where: { companyId: null, name: 'Company Admin' },
    });
    await db.user.create({
      data: {
        id: 'support-operator',
        fullName: 'Olga Operator',
        email: 'operator@support.test',
        passwordHash: await bcrypt.hash(PASSWORD, 4),
        isSuperAdmin: true,
        roleId: role.id,
      },
    });
    operator = as(app, await login(app, 'operator@support.test'));
    admin = as(app, await login(app, ALPHA.users.admin.email));
    manager = as(app, await login(app, ALPHA.users.manager.email));
    finance = as(app, await login(app, ALPHA.users.finance.email));
    beta = as(app, await login(app, BETA.users.admin.email));
  });

  afterAll(async () => {
    await app.close();
  });

  it('a manager writes; their admin and the operator see it, others do not', async () => {
    const res = await manager
      .post('/api/support/requests')
      .send({ subject: 'Excel', message: ' How do I export? ' })
      .expect(201);
    id = (res.body as Request).id;
    expect(res.body).toMatchObject({
      status: 'OPEN',
      awaitingSupport: true,
      messages: [{ body: 'How do I export?', fromSupport: false }],
    });

    expect(await ids(manager)).toEqual([id]);
    expect(await ids(admin)).toEqual([id]);
    expect(await ids(operator, 'WAITING')).toEqual([id]);
    expect(await ids(finance)).toEqual([]);
    expect(await ids(beta)).toEqual([]);

    for (const outsider of [finance, beta]) {
      await outsider.get(`/api/support/requests/${id}`).expect(404);
      await outsider
        .post(`/api/support/requests/${id}/messages`)
        .send({ message: 'x' })
        .expect(404);
      await outsider.post(`/api/support/requests/${id}/close`).expect(404);
    }
    expect(await told('support-operator')).toEqual(['supportRequested']);
  });

  it('the operator answers as support, and the writer is told', async () => {
    await operator
      .post(`/api/support/requests/${id}/messages`)
      .send({ message: 'With the button' })
      .expect(201);

    const seen = (await manager.get(`/api/support/requests/${id}`))
      .body as Request;
    expect(seen.awaitingSupport).toBe(false);
    expect(seen.messages[1]).toMatchObject({
      fromSupport: true,
      authorName: null,
    });
    expect(await ids(operator, 'ANSWERED')).toEqual([id]);
    expect(await told(ALPHA.users.manager.id)).toEqual(['supportReplied']);
    expect(await told(ALPHA.users.admin.id)).toEqual([]);
  });

  it('closes, and opens again when the company writes', async () => {
    await operator.post(`/api/support/requests/${id}/close`).expect(201);
    await operator.post(`/api/support/requests/${id}/close`).expect(409);
    expect(await ids(operator, 'CLOSED')).toEqual([id]);

    const res = await manager
      .post(`/api/support/requests/${id}/messages`)
      .send({ message: 'Still stuck' })
      .expect(201);
    expect(res.body).toMatchObject({ status: 'OPEN', awaitingSupport: true });
  });

  it('a read-only company can still write', async () => {
    const subscription = await db.subscription.findUniqueOrThrow({
      where: { companyId: BETA.companyId },
    });
    await db.subscription.update({
      where: { id: subscription.id },
      data: { status: 'PAST_DUE' },
    });
    try {
      await beta
        .post('/api/support/requests')
        .send({ subject: 'Payment', message: 'How do we pay?' })
        .expect(201);
    } finally {
      await db.subscription.update({
        where: { id: subscription.id },
        data: { status: subscription.status },
      });
    }
  });

  it('only the operator sets the contacts, everyone reads them', async () => {
    const contacts = {
      phone: '+996 700 123 456',
      telegram: 'https://t.me/kerege_support',
      email: '',
    };
    await admin.put('/api/support/contacts').send(contacts).expect(403);
    await operator
      .put('/api/support/contacts')
      .send({ email: 'not-an-email' })
      .expect(400);
    await operator.put('/api/support/contacts').send(contacts).expect(200);

    const res = await manager.get('/api/support/contacts').expect(200);
    expect(res.body).toEqual({
      phone: '+996 700 123 456',
      whatsapp: null,
      telegram: 'kerege_support',
      email: null,
      hours: null,
    });
    await operator
      .post('/api/support/requests')
      .send({ subject: 'x', message: 'x' })
      .expect(403);
  });
});
