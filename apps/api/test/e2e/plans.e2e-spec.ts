import * as bcrypt from 'bcrypt';
import { PrismaService } from '@/database/prisma.service';
import { as, createE2eApp, E2eApp, login } from './app';
import { PASSWORD } from './fixtures';

const DAY = 24 * 60 * 60 * 1000;

type Me = {
  permissions: string[];
  company: { readOnly: boolean; readOnlyReason: string | null };
};

/**
 * A company's way through its plan: trial, trial over, asking to keep the
 * plan, approval, unpaid, downgrade. Uses a company of its own, created the
 * way the operator does it.
 */
describe('Plan path (e2e)', () => {
  let app: E2eApp;
  let db: PrismaService;
  let operator: ReturnType<typeof as>;
  let admin: ReturnType<typeof as>;
  let companyId: string;
  let business: string;
  let start: string;
  let financeRoleId: string;

  const systemRole = async (name: string) =>
    (await db.role.findFirstOrThrow({ where: { companyId: null, name } })).id;
  const planId = async (name: string) =>
    (await db.plan.findUniqueOrThrow({ where: { name } })).id;
  const setPlan = (body: Record<string, unknown>) =>
    operator.put(`/api/plans/companies/${companyId}`).send(body).expect(200);
  const requestStatus = async () =>
    (
      await db.planRequest.findFirstOrThrow({
        where: { companyId },
        orderBy: { createdAt: 'desc' },
      })
    ).status;
  const me = async () => {
    const { body } = await admin.get('/api/auth/me').expect(200);
    return ((body as { user?: Me }).user ?? body) as Me;
  };
  const addUser = (n: number) =>
    admin.post('/api/users').send({
      fullName: `Finance ${n}`,
      email: `finance${n}@plans.test`,
      password: PASSWORD,
      roleId: financeRoleId,
    });

  beforeAll(async () => {
    app = await createE2eApp();
    db = app.get(PrismaService);
    business = await planId('Business');
    start = await planId('Start');
    financeRoleId = await systemRole('Finance');

    await db.user.create({
      data: {
        fullName: 'Operator',
        email: 'operator@plans.test',
        passwordHash: await bcrypt.hash(PASSWORD, 4),
        isSuperAdmin: true,
        roleId: await systemRole('Company Admin'),
      },
    });
    operator = as(app, await login(app, 'operator@plans.test'));

    const created = await operator
      .post('/api/companies')
      .send({
        name: 'Plans Co',
        adminFullName: 'Plans Admin',
        adminEmail: 'admin@plans.test',
        adminPassword: PASSWORD,
      })
      .expect(201);
    companyId = (created.body as { company: { id: string } }).company.id;
    await db.user.updateMany({
      where: { companyId },
      data: { mustChangePassword: false },
    });
    admin = as(app, await login(app, 'admin@plans.test'));
  });

  afterAll(async () => {
    await app.close();
  });

  it('companies see no price of a plan priced by agreement', async () => {
    type Listed = {
      name: string;
      priceByAgreement: boolean;
      priceMonthly: string | null;
      priceYearly: string | null;
    };
    const find = (body: unknown, name: string) =>
      (body as Listed[]).find((plan) => plan.name === name);
    const hidden = { priceByAgreement: true, priceMonthly: null };

    const { body: offered } = await admin
      .get('/api/plans/available')
      .expect(200);
    expect(find(offered, 'Enterprise')).toMatchObject({
      ...hidden,
      priceYearly: null,
    });
    expect(find(offered, 'Business')).toMatchObject({ priceMonthly: '395' });

    const { body: all } = await operator.get('/api/plans').expect(200);
    expect(find(all, 'Enterprise')).toMatchObject({ priceMonthly: '1500' });

    // Nor when it is the company's own plan.
    const before = await db.subscription.findUniqueOrThrow({
      where: { companyId },
    });
    await db.subscription.update({
      where: { companyId },
      data: { planId: await planId('Enterprise') },
    });
    const { body: own } = await admin.get('/api/plans/me').expect(200);
    expect(
      (own as { subscription: { plan: Listed } }).subscription.plan,
    ).toMatchObject(hidden);
    await db.subscription.update({
      where: { companyId },
      data: { planId: before.planId },
    });

    await admin.get('/api/plans/email-status').expect(403);
    await operator
      .get('/api/plans/email-status')
      .expect(200, { configured: Boolean(process.env.SMTP_HOST) });
  });

  it('starts on a trial that turns read-only when it ends', async () => {
    expect((await me()).company.readOnly).toBe(false);

    await db.subscription.update({
      where: { companyId },
      data: { currentPeriodEnd: new Date(Date.now() - DAY) },
    });

    expect((await me()).company).toMatchObject({
      readOnly: true,
      readOnlyReason: 'TRIAL_ENDED',
    });
    const refused = await admin
      .post('/api/projects')
      .send({ name: 'P' })
      .expect(403);
    expect(refused.body).toMatchObject({
      code: 'COMPANY_READ_ONLY',
      reason: 'TRIAL_ENDED',
    });
  });

  it('can ask to keep the trial plan, answered only once it is active', async () => {
    await admin
      .post('/api/plans/requests')
      .send({ planId: business })
      .expect(201);

    // Saved with the ended trial still on it: nothing was answered.
    await setPlan({ planId: business, status: 'TRIAL' });
    expect(await requestStatus()).toBe('PENDING');

    await setPlan({ planId: business, status: 'ACTIVE' });
    expect(await requestStatus()).toBe('APPROVED');
    expect((await me()).company.readOnly).toBe(false);

    await admin
      .post('/api/plans/requests')
      .send({ planId: business })
      .expect(400);
  });

  it('turns read-only while unpaid or canceled, not on a passed date alone', async () => {
    for (const status of ['PAST_DUE', 'CANCELED']) {
      await setPlan({ planId: business, status });
      expect((await me()).company).toMatchObject({
        readOnly: true,
        readOnlyReason: status,
      });
    }

    await setPlan({
      planId: business,
      status: 'ACTIVE',
      currentPeriodEnd: '2026-01-01',
    });
    expect((await me()).company.readOnly).toBe(false);
  });

  it('holds the smaller plan to its limits after a downgrade', async () => {
    for (let n = 1; n <= 5; n++) await addUser(n).expect(201);
    const second = await admin
      .post('/api/branches')
      .send({ name: 'Second' })
      .expect(201);
    const branch = `/api/branches/${(second.body as { id: string }).id}`;
    await admin.post(`${branch}/deactivate`).expect(201);

    await setPlan({ planId: start, status: 'ACTIVE' });

    const reopened = await admin.post(`${branch}/reactivate`).expect(403);
    expect(reopened.body).toMatchObject({ code: 'PLAN_FEATURE_UNAVAILABLE' });

    const user = await db.user.findUniqueOrThrow({
      where: { email: 'finance1@plans.test' },
    });
    await admin
      .patch(`/api/users/${user.id}`)
      .send({ isActive: false })
      .expect(200);
    const url = `/api/companies/${companyId}/users/${user.id}/reactivate`;
    const refused = await operator.post(url).expect(403);
    expect(refused.body).toMatchObject({
      code: 'PLAN_LIMIT_REACHED',
      resource: 'users',
      limit: 5,
    });

    // A bought seat makes room.
    await setPlan({ planId: start, status: 'ACTIVE', extraUsers: 1 });
    await operator.post(url).expect(201);
  });
});
