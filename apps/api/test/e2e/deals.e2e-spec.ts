import { ALPHA, UNITS, alphaUnit } from './fixtures';
import { as, createE2eApp, Deal, E2eApp, login, reserve, today } from './app';

const [unitA, unitB, unitC, unitD] = UNITS.deals.map(alphaUnit);
const price = ALPHA.unitPrice;

describe('Deals (e2e)', () => {
  let app: E2eApp;
  let admin: ReturnType<typeof as>;
  let manager: ReturnType<typeof as>;

  beforeAll(async () => {
    app = await createE2eApp();
    admin = as(app, await login(app, ALPHA.users.admin.email));
    manager = as(app, await login(app, ALPHA.users.manager.email));
  });

  afterAll(async () => {
    await app.close();
  });

  const unitStatus = async (unitId: string) =>
    (await admin.get(`/api/units/${unitId}`).expect(200)).body.status;

  it('takes a deal from reservation through contract to active', async () => {
    const deal = await reserve(admin, unitA, ALPHA.clients.complete.id, price);
    expect(deal).toMatchObject({
      status: 'RESERVED',
      salePrice: price,
      companyId: ALPHA.companyId,
    });
    expect(deal.dealNumber).toEqual(expect.any(String));
    expect(await unitStatus(unitA)).toBe('RESERVED');

    // The unit is taken: nobody else can book it.
    const second = await admin.post('/api/deals/reserve').send({
      unitId: unitA,
      clientId: ALPHA.clients.incomplete.id,
      salePrice: price,
    });
    expect(second.status).toBe(409);

    // A deal can't skip the contract.
    await admin.post(`/api/deals/${deal.id}/activate`).expect(409);

    const signed = await admin
      .post(`/api/deals/${deal.id}/sign-contract`)
      .send({ contractNumber: 'E2E-001', contractDate: today() })
      .expect(201);
    expect(signed.body.status).toBe('CONTRACT_SIGNED');

    const active = await admin
      .post(`/api/deals/${deal.id}/activate`)
      .expect(201);
    expect(active.body.status).toBe('ACTIVE');

    const fetched = await admin.get(`/api/deals/${deal.id}`).expect(200);
    expect(fetched.body.status).toBe('ACTIVE');

    const list = await admin.get('/api/deals?limit=100').expect(200);
    expect(list.body.items.map((d: Deal) => d.id)).toContain(deal.id);
  });

  it('will not sign a contract while the client has no passport', async () => {
    const deal = await reserve(
      admin,
      unitB,
      ALPHA.clients.incomplete.id,
      price,
    );

    const res = await admin
      .post(`/api/deals/${deal.id}/sign-contract`)
      .send({ contractNumber: 'E2E-002', contractDate: today() })
      .expect(422);
    expect(JSON.stringify(res.body)).toContain('passport');

    const still = await admin.get(`/api/deals/${deal.id}`).expect(200);
    expect(still.body.status).toBe('RESERVED');
  });

  it('cancelling a reservation frees the unit for the next buyer', async () => {
    const deal = await reserve(admin, unitC, ALPHA.clients.complete.id, price);

    const cancelled = await admin
      .post(`/api/deals/${deal.id}/cancel`)
      .send({ reason: 'Client changed their mind' })
      .expect(201);
    expect(cancelled.body.status).toBe('CANCELLED');
    expect(await unitStatus(unitC)).toBe('AVAILABLE');

    // A dead deal stays dead.
    await admin
      .post(`/api/deals/${deal.id}/sign-contract`)
      .send({ contractNumber: 'E2E-003', contractDate: today() })
      .expect(409);

    const rebooked = await reserve(
      admin,
      unitC,
      ALPHA.clients.complete.id,
      price,
    );
    expect(rebooked.id).not.toBe(deal.id);
  });

  it("a manager's discount above their limit waits for approval", async () => {
    // Sales Manager's own limit is 5 %.
    const deal = await reserve(
      manager,
      unitD,
      ALPHA.clients.complete.id,
      price,
      { discountPercent: 10 },
    );
    expect(deal.discountApprovalStatus).toBe('PENDING');

    // The manager can't approve their own request...
    await manager.post(`/api/deals/${deal.id}/discount/approve`).expect(403);
    // ...and nothing can be signed while it's pending.
    await manager
      .post(`/api/deals/${deal.id}/sign-contract`)
      .send({ contractNumber: 'E2E-004', contractDate: today() })
      .expect(409);

    const approved = await admin
      .post(`/api/deals/${deal.id}/discount/approve`)
      .send({})
      .expect(201);
    expect(approved.body.discountApprovalStatus).toBe('APPROVED');
    expect(approved.body.salePrice).toBe(price * 0.9);

    await manager
      .post(`/api/deals/${deal.id}/sign-contract`)
      .send({ contractNumber: 'E2E-004', contractDate: today() })
      .expect(201);
  });

  it('rejects malformed input before it reaches the database', async () => {
    const res = await admin
      .post('/api/deals/reserve')
      .send({ unitId: 'not-a-uuid', clientId: ALPHA.clients.complete.id })
      .expect(400);
    expect(JSON.stringify(res.body)).toContain('unitId');

    await admin
      .post('/api/deals/reserve')
      .send({
        unitId: alphaUnit(9),
        clientId: ALPHA.clients.complete.id,
        salePrice: price,
        isAdmin: true,
      })
      .expect(400);
  });
});
