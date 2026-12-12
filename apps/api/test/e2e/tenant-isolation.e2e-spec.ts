import { ALPHA, BETA, UNITS, alphaUnit } from './fixtures';
import { as, createE2eApp, Deal, E2eApp, login, reserve, today } from './app';

const [alphaUnitId] = UNITS.isolation.map(alphaUnit);

/**
 * Every query is scoped by hand (`companyId: user.companyId`), so one missed
 * filter is a leak. These go through HTTP with a real token from each
 * tenant and try the other one's ids.
 */
describe('Tenant isolation (e2e)', () => {
  let app: E2eApp;
  let alpha: ReturnType<typeof as>;
  let beta: ReturnType<typeof as>;
  let alphaDeal: Deal;
  let betaDeal: Deal;

  const ids = (body: { items?: { id: string }[] } | { id: string }[]) =>
    (Array.isArray(body) ? body : (body.items ?? [])).map((x) => x.id);

  beforeAll(async () => {
    app = await createE2eApp();
    alpha = as(app, await login(app, ALPHA.users.admin.email));
    beta = as(app, await login(app, BETA.users.admin.email));

    alphaDeal = await reserve(
      alpha,
      alphaUnitId,
      ALPHA.clients.complete.id,
      ALPHA.unitPrice,
      { deposit: 1_000, depositPaymentMethod: 'CASH' },
    );
    betaDeal = await reserve(
      beta,
      BETA.unitId,
      BETA.clients.complete.id,
      BETA.unitPrice,
      { deposit: 2_000, depositPaymentMethod: 'CASH' },
    );
  });

  afterAll(async () => {
    await app.close();
  });

  it("can't read another company's records by id", async () => {
    await alpha.get(`/api/deals/${betaDeal.id}`).expect(404);
    await alpha.get(`/api/clients/${BETA.clients.complete.id}`).expect(404);
    await alpha.get(`/api/units/${BETA.unitId}`).expect(404);
    await alpha.get(`/api/projects/${BETA.projectId}`).expect(404);

    await beta.get(`/api/deals/${alphaDeal.id}`).expect(404);
    await beta.get(`/api/clients/${ALPHA.clients.complete.id}`).expect(404);
    await beta.get(`/api/units/${alphaUnitId}`).expect(404);
    await beta.get(`/api/projects/${ALPHA.projectId}`).expect(404);
  });

  it("lists never include another company's records", async () => {
    const deals = await alpha.get('/api/deals?limit=100').expect(200);
    expect(ids(deals.body)).toContain(alphaDeal.id);
    expect(ids(deals.body)).not.toContain(betaDeal.id);

    const betaDeals = await beta.get('/api/deals?limit=100').expect(200);
    expect(ids(betaDeals.body)).toEqual([betaDeal.id]);

    const clients = await beta.get('/api/clients?limit=100').expect(200);
    expect(ids(clients.body)).toEqual([BETA.clients.complete.id]);

    const projects = await beta.get('/api/projects').expect(200);
    expect(ids(projects.body)).toEqual([BETA.projectId]);

    // Money: Beta's register holds Beta's deposit and nothing of Alpha's.
    const register = await beta.get('/api/payments?limit=100').expect(200);
    expect(register.body.totals.received).toBe(2_000);
    expect(
      (register.body.items as { deal: { id: string } }[]).map((p) => p.deal.id),
    ).toEqual([betaDeal.id]);
  });

  it("can't act on another company's deal", async () => {
    await alpha
      .post(`/api/deals/${betaDeal.id}/payments`)
      .send({
        amount: 10,
        paymentType: 'INSTALLMENT',
        paymentMethod: 'CASH',
        paidAt: today(),
      })
      .expect(404);
    await alpha
      .post(`/api/deals/${betaDeal.id}/cancel`)
      .send({ reason: 'cross-tenant' })
      .expect(404);
    await alpha
      .post(`/api/deals/${betaDeal.id}/sign-contract`)
      .send({ contractNumber: 'X', contractDate: today() })
      .expect(404);

    const untouched = await beta.get(`/api/deals/${betaDeal.id}`).expect(200);
    expect(untouched.body.status).toBe('RESERVED');
    expect(untouched.body.payments).toHaveLength(1);
  });

  it("can't book across companies with someone else's unit or client", async () => {
    // Alpha's client on Beta's unit, and Beta's client on Alpha's unit.
    await alpha
      .post('/api/deals/reserve')
      .send({
        unitId: BETA.unitId,
        clientId: ALPHA.clients.incomplete.id,
        salePrice: BETA.unitPrice,
      })
      .expect(404);
    await alpha
      .post('/api/deals/reserve')
      .send({
        unitId: alphaUnit(9),
        clientId: BETA.clients.complete.id,
        salePrice: ALPHA.unitPrice,
      })
      .expect(404);
  });
});
