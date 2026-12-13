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

const [scheduled, paidUp] = UNITS.handover.map(alphaUnit);
const price = ALPHA.unitPrice; // 50 000 for 50 m², 1 000 a m²

type Handed = Deal & {
  handedOverAt: string | null;
  remeasure: {
    contractArea: number;
    actualArea: number;
    pricePerSqm: number;
    amount: number;
  } | null;
  unit: { id: string; status: string; area: number };
};

const tomorrow = () => {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  return d.toISOString().slice(0, 10);
};

describe('Remeasure and handover (e2e)', () => {
  let app: E2eApp;
  let admin: ReturnType<typeof as>;
  let finance: ReturnType<typeof as>;

  beforeAll(async () => {
    app = await createE2eApp();
    admin = as(app, await login(app, ALPHA.users.admin.email));
    finance = as(app, await login(app, ALPHA.users.finance.email));
  });

  afterAll(async () => {
    await app.close();
  });

  const pay = (dealId: string, amount: number, paymentType = 'INSTALLMENT') =>
    admin
      .post(`/api/deals/${dealId}/payments`)
      .send({ amount, paymentType, paymentMethod: 'CASH', paidAt: today() });

  it('adds a surcharge for more area as one more installment, then hands the keys over', async () => {
    const deal = await activeDeal(
      admin,
      scheduled,
      ALPHA.clients.complete.id,
      price,
    );
    await admin
      .post(`/api/deals/${deal.id}/payment-schedule`)
      .send({ installments: 2, firstPaymentDate: today() })
      .expect(201);
    await pay(deal.id, 25_000).expect(201);

    const survey = { actualArea: 52, measuredAt: today() };
    // On a schedule, the surcharge needs its own due date.
    await admin
      .post(`/api/deals/${deal.id}/remeasure`)
      .send(survey)
      .expect(400);
    const res = await admin
      .post(`/api/deals/${deal.id}/remeasure`)
      .send({ ...survey, surchargeDueDate: tomorrow() })
      .expect(201);
    const d = res.body as Handed;
    expect(d).toMatchObject({
      salePrice: 52_000,
      status: 'ACTIVE',
      remeasure: {
        contractArea: 50,
        actualArea: 52,
        pricePerSqm: 1_000,
        amount: 2_000,
      },
      unit: { area: 52 },
    });
    expect(d.paymentSchedules.map((s) => [s.amount, s.status])).toEqual([
      [25_000, 'PAID'],
      [25_000, 'PENDING'],
      [2_000, 'PENDING'],
    ]);
    await admin
      .post(`/api/deals/${deal.id}/remeasure`)
      .send({ ...survey, surchargeDueDate: tomorrow() })
      .expect(409);

    // Keys: not ahead of time, by someone who manages deals, once.
    await admin
      .post(`/api/deals/${deal.id}/handover`)
      .send({ handedOverAt: tomorrow() })
      .expect(400);
    await finance
      .post(`/api/deals/${deal.id}/handover`)
      .send({ handedOverAt: today() })
      .expect(403);
    const handed = await admin
      .post(`/api/deals/${deal.id}/handover`)
      .send({ handedOverAt: today(), note: 'Keys, 2 sets; meters read' })
      .expect(201);
    expect((handed.body as Handed).handedOverAt?.slice(0, 10)).toBe(today());
    await admin
      .post(`/api/deals/${deal.id}/handover`)
      .send({ handedOverAt: today() })
      .expect(409);
  });

  it('leaves less area paid beyond the price, and lets that excess be refunded', async () => {
    const deal = await activeDeal(
      admin,
      paidUp,
      ALPHA.clients.complete.id,
      price,
    );
    const paid = await pay(deal.id, price, 'FINAL').expect(201);
    expect((paid.body as Deal).status).toBe('COMPLETED');

    const res = await admin
      .post(`/api/deals/${deal.id}/remeasure`)
      .send({ actualArea: 48.5, measuredAt: today() })
      .expect(201);
    expect(res.body).toMatchObject({
      salePrice: 48_500,
      status: 'COMPLETED',
      remeasure: { amount: -1_500 },
    });

    // 1 500 is owed back; more than that is not.
    await pay(deal.id, 2_000, 'REFUND').expect(409);
    const refund = await pay(deal.id, 1_500, 'REFUND').expect(201);
    expect((refund.body as Deal).status).toBe('COMPLETED');
  });
});
