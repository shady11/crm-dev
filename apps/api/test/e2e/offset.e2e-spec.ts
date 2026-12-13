import { ALPHA, UNITS, alphaUnit } from './fixtures';
import {
  activeDeal,
  as,
  createE2eApp,
  Deal,
  E2eApp,
  login,
  today,
} from './app';

const [unitId] = UNITS.offset.map(alphaUnit);
const price = ALPHA.unitPrice; // 50 000

type FinanceOverview = {
  collectedThisMonth: number;
  offsetThisMonth: number;
  cashFlowByMethod: { method: string }[];
};

describe('Set-off (barter) payments (e2e)', () => {
  let app: E2eApp;
  let admin: ReturnType<typeof as>;

  beforeAll(async () => {
    app = await createE2eApp();
    admin = as(app, await login(app, ALPHA.users.admin.email));
  });

  afterAll(async () => {
    await app.close();
  });

  it('pays the debt down without counting as money', async () => {
    const deal = await activeDeal(
      admin,
      unitId,
      ALPHA.clients.complete.id,
      price,
    );
    const overview = async () =>
      (await admin.get('/api/dashboard/finance-overview').expect(200))
        .body as FinanceOverview;
    const before = await overview();

    const offset = {
      amount: 30_000,
      paymentType: 'INSTALLMENT',
      paymentMethod: 'OFFSET',
      paidAt: today(),
    };
    // What was taken in place of money must be said.
    await admin.post(`/api/deals/${deal.id}/payments`).send(offset).expect(400);
    const res = await admin
      .post(`/api/deals/${deal.id}/payments`)
      .send({ ...offset, note: 'Windows for block B, act No. 7' })
      .expect(201);
    const payment = (res.body as Deal).payments.find(
      (p) => p.amount === 30_000,
    );
    expect(payment).toMatchObject({ receiptNumber: null });

    // No receipt: no money came in.
    await admin
      .post(`/api/deals/${deal.id}/payments/${payment.id}/receipt`)
      .expect(400);

    // The rest in money completes the deal: the set-off counted.
    const done = await admin
      .post(`/api/deals/${deal.id}/payments`)
      .send({
        amount: 20_000,
        paymentType: 'FINAL',
        paymentMethod: 'CASH',
        paidAt: today(),
      })
      .expect(201);
    expect((done.body as Deal).status).toBe('COMPLETED');

    const after = await overview();
    expect(after.collectedThisMonth - before.collectedThisMonth).toBe(20_000);
    expect(after.offsetThisMonth - before.offsetThisMonth).toBe(30_000);
    expect(after.cashFlowByMethod.map((m) => m.method)).not.toContain('OFFSET');
  });
});
