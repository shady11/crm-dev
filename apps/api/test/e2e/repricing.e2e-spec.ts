import { ALPHA, BETA, UNITS, alphaUnit } from './fixtures';
import { as, createE2eApp, E2eApp, login, reserve } from './app';

const [unitA, unitB] = UNITS.repricing.map(alphaUnit);
const price = ALPHA.unitPrice;

type Item = {
  unitId: string;
  currentPrice: number;
  newPrice: number;
  outcome: string;
  skipReason?: string;
};

describe('Bulk repricing (e2e)', () => {
  let app: E2eApp;
  let admin: ReturnType<typeof as>;
  let manager: ReturnType<typeof as>;
  const url = `/api/projects/${ALPHA.projectId}/units/reprice`;

  beforeAll(async () => {
    app = await createE2eApp();
    admin = as(app, await login(app, ALPHA.users.admin.email));
    manager = as(app, await login(app, ALPHA.users.manager.email));
  });

  afterAll(async () => {
    await app.close();
  });

  const unitPrice = async (unitId: string) =>
    Number((await admin.get(`/api/units/${unitId}`).expect(200)).body.price);

  it('previews new prices without saving them', async () => {
    const res = await admin
      .post(`${url}?preview=true`)
      .send({ unitIds: [unitA, unitB], mode: 'PERCENT', value: 5 })
      .expect(201);

    expect(res.body.preview).toBe(true);
    expect(res.body.summary).toMatchObject({
      matched: 2,
      toChange: 2,
      totalBefore: price * 2,
      totalAfter: price * 1.05 * 2,
    });
    expect(res.body.items.map((i: Item) => [i.outcome, i.newPrice])).toEqual([
      ['change', price * 1.05],
      ['change', price * 1.05],
    ]);
    expect(await unitPrice(unitA)).toBe(price);
  });

  it('applies the prices, keeps the reason in the history, and leaves a booked unit alone', async () => {
    await reserve(admin, unitB, ALPHA.clients.complete.id, price);

    // 50 m² × +200 per m² = +10 000, rounded to the hundred.
    const res = await admin
      .post(url)
      .send({
        unitIds: [unitA, unitB],
        mode: 'PER_SQM_DELTA',
        value: 200,
        rounding: 100,
        note: 'Floor slab done',
      })
      .expect(201);

    expect(res.body.batchId).toEqual(expect.any(String));
    expect(res.body.summary).toMatchObject({
      toChange: 1,
      skipped: 1,
      applied: 1,
      requested: 0,
    });
    const skipped = res.body.items.find((i: Item) => i.unitId === unitB);
    expect(skipped).toMatchObject({
      outcome: 'skipped',
      skipReason: 'underDeal',
    });

    expect(await unitPrice(unitA)).toBe(price + 10_000);
    expect(await unitPrice(unitB)).toBe(price);

    const history = await admin
      .get(`/api/units/${unitA}/price-history`)
      .expect(200);
    expect(history.body[0]).toMatchObject({
      fromPrice: price,
      toPrice: price + 10_000,
      note: 'Floor slab done',
      batchId: res.body.batchId,
    });
  });

  it("sends a sales head's repricing for approval, then approves it in one go", async () => {
    const head = as(app, await login(app, ALPHA.users.head.email));
    const before = await unitPrice(unitA);

    const res = await head
      .post(url)
      .send({ unitIds: [unitA], mode: 'AMOUNT', value: 1_000, note: 'Q1' })
      .expect(201);
    expect(res.body).toMatchObject({
      needsApproval: true,
      summary: { applied: 0, requested: 1 },
    });
    // Waits: the unit keeps its price until someone approves.
    expect(await unitPrice(unitA)).toBe(before);

    const pending = await admin
      .get(`/api/unit-price-requests?status=PENDING&unitId=${unitA}`)
      .expect(200);
    expect(pending.body.items[0]).toMatchObject({
      batchId: res.body.batchId,
      note: 'Q1',
    });

    await head
      .post(`/api/unit-price-requests/batches/${res.body.batchId}/approve`)
      .expect(403);
    const decided = await admin
      .post(`/api/unit-price-requests/batches/${res.body.batchId}/approve`)
      .expect(201);
    expect(decided.body.decided).toBe(1);
    expect(await unitPrice(unitA)).toBe(before + 1_000);

    // Nothing left to decide.
    await admin
      .post(`/api/unit-price-requests/batches/${res.body.batchId}/approve`)
      .expect(404);
  });

  it('refuses invalid input', async () => {
    await admin
      .post(url)
      .send({ unitIds: [unitA], mode: 'PERCENT', value: -100 })
      .expect(400);
    await admin
      .post(url)
      .send({ unitIds: [unitA], mode: 'SQUARE', value: 1 })
      .expect(400);
    await admin
      .post(url)
      .send({ floorFrom: 5, floorTo: 2, mode: 'AMOUNT', value: 1 })
      .expect(400);
  });

  it('needs the price permission', async () => {
    await manager
      .post(url)
      .send({ unitIds: [unitA], mode: 'PERCENT', value: 5 })
      .expect(403);
  });

  it("can't reach another company's project or unit", async () => {
    await admin
      .post(`/api/projects/${BETA.projectId}/units/reprice?preview=true`)
      .send({ mode: 'PERCENT', value: 5 })
      .expect(404);
    await admin.get(`/api/units/${BETA.unitId}/price-history`).expect(404);
  });
});
