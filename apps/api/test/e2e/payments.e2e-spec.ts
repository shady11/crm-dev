import { ALPHA, UNITS, alphaUnit } from './fixtures';
import {
  activeDeal,
  as,
  createE2eApp,
  Deal,
  E2eApp,
  login,
  reserve,
  today,
} from './app';

const [unitA, unitB, unitC] = UNITS.payments.map(alphaUnit);
const price = ALPHA.unitPrice; // 50 000

const pay = (amount: number, paymentType = 'INSTALLMENT') => ({
  amount,
  paymentType,
  paymentMethod: 'CASH',
  paidAt: today(),
});

const livePayments = (deal: Deal) =>
  deal.payments.filter((p) => p.deletedAt == null);
const net = (deal: Deal) =>
  livePayments(deal).reduce((sum, p) => sum + p.amount, 0);

describe('Payments and refunds (e2e)', () => {
  let app: E2eApp;
  let admin: ReturnType<typeof as>;
  let manager: ReturnType<typeof as>;
  let finance: ReturnType<typeof as>;

  beforeAll(async () => {
    app = await createE2eApp();
    admin = as(app, await login(app, ALPHA.users.admin.email));
    manager = as(app, await login(app, ALPHA.users.manager.email));
    finance = as(app, await login(app, ALPHA.users.finance.email));
  });

  afterAll(async () => {
    await app.close();
  });

  it('runs an installment plan to completion, through a refund and a void', async () => {
    const deal = await activeDeal(
      admin,
      unitA,
      ALPHA.clients.complete.id,
      price,
    );

    // Two installments of 25 000.
    const scheduled = await admin
      .post(`/api/deals/${deal.id}/payment-schedule`)
      .send({ installments: 2, firstPaymentDate: today() })
      .expect(201);
    const schedules = (scheduled.body as Deal).paymentSchedules;
    expect(schedules).toHaveLength(2);
    expect(schedules.map((s) => s.amount)).toEqual([25_000, 25_000]);

    // A second schedule on the same deal is refused.
    await admin
      .post(`/api/deals/${deal.id}/payment-schedule`)
      .send({ installments: 3, firstPaymentDate: today() })
      .expect(409);

    // First installment: applied to schedule row 1, gets a receipt number.
    let res = await admin
      .post(`/api/deals/${deal.id}/payments`)
      .send(pay(25_000))
      .expect(201);
    let body = res.body as Deal;
    expect(body.paymentSchedules.map((s) => s.status)).toEqual([
      'PAID',
      'PENDING',
    ]);
    expect(livePayments(body)[0].receiptNumber).toEqual(expect.any(String));

    // Money in can't exceed the price, money out can't exceed what came in.
    await admin
      .post(`/api/deals/${deal.id}/payments`)
      .send(pay(25_001))
      .expect(409);
    await admin
      .post(`/api/deals/${deal.id}/payments`)
      .send(pay(25_001, 'REFUND'))
      .expect(409);

    // Future-dated money is not money received.
    const tomorrow = new Date(Date.now() + 2 * 86_400_000)
      .toISOString()
      .slice(0, 10);
    await admin
      .post(`/api/deals/${deal.id}/payments`)
      .send({ ...pay(100), paidAt: tomorrow })
      .expect(400);

    // A refund is stored negative and has no receipt.
    res = await finance
      .post(`/api/deals/${deal.id}/payments`)
      .send(pay(5_000, 'REFUND'))
      .expect(201);
    body = res.body as Deal;
    const refund = livePayments(body).find((p) => p.paymentType === 'REFUND');
    expect(refund).toMatchObject({ amount: -5_000, receiptNumber: null });
    expect(net(body)).toBe(20_000);

    // A mistyped payment: entered, then voided by Finance with a reason.
    res = await admin
      .post(`/api/deals/${deal.id}/payments`)
      .send(pay(1_000))
      .expect(201);
    const mistake = livePayments(res.body as Deal).find(
      (p) => p.amount === 1_000,
    );

    // Sales Manager records payments but cannot void them.
    await manager
      .post(`/api/deals/${deal.id}/payments/${mistake.id}/void`)
      .send({ reason: 'Typed the wrong amount' })
      .expect(403);
    // The reason is the audit trail, so it's required.
    await finance
      .post(`/api/deals/${deal.id}/payments/${mistake.id}/void`)
      .send({ reason: '' })
      .expect(400);
    await finance
      .post(`/api/deals/${deal.id}/payments/${mistake.id}/void`)
      .send({ reason: 'Typed the wrong amount' })
      .expect(201);
    // Voiding twice is refused.
    await finance
      .post(`/api/deals/${deal.id}/payments/${mistake.id}/void`)
      .send({ reason: 'Typed the wrong amount' })
      .expect(404);

    body = (await admin.get(`/api/deals/${deal.id}`).expect(200)).body;
    expect(net(body)).toBe(20_000);
    expect(body.status).toBe('ACTIVE');

    // Paying the remaining 30 000 completes the sale on its own.
    res = await admin
      .post(`/api/deals/${deal.id}/payments`)
      .send(pay(30_000))
      .expect(201);
    body = res.body as Deal;
    expect(net(body)).toBe(price);
    expect(body.paymentSchedules.every((s) => s.status === 'PAID')).toBe(true);
    expect(body.status).toBe('COMPLETED');

    // The register shows every live movement and the right totals.
    const register = await finance
      .get(`/api/payments?search=${encodeURIComponent(deal.dealNumber)}`)
      .expect(200);
    expect(register.body.totals).toMatchObject({
      received: 55_000,
      refunded: 5_000,
      net: 50_000,
    });
  });

  it('takes a schedule with a first payment and its own amounts and dates', async () => {
    const deal = await activeDeal(
      admin,
      unitC,
      ALPHA.clients.complete.id,
      price,
    );
    const url = `/api/deals/${deal.id}/payment-schedule`;
    const row = (dueDate: string, amount: number) => ({ dueDate, amount });

    // It has to cover exactly what is left to pay.
    const short = await admin
      .post(url)
      .send({ rows: [row('2099-01-15', 49_999)] })
      .expect(409);
    expect(short.body).toMatchObject({
      code: 'schedule.totalMismatch',
      remaining: price,
    });
    for (const rows of [
      [],
      [row('2099-01-15', 60_000), row('2099-02-15', -10_000)],
      [{ amount: price }],
      [row('soon', price)],
    ]) {
      await admin.post(url).send({ rows }).expect(400);
    }

    const res = await admin
      .post(url)
      .send({
        rows: [
          row('2099-01-15', 20_000),
          row('2099-09-01', 22_500.5),
          row('2099-04-10', 7_499.5),
        ],
      })
      .expect(201);
    expect((res.body as Deal).paymentSchedules.map((s) => s.amount)).toEqual([
      20_000, 7_499.5, 22_500.5,
    ]);

    // Money still goes to the earliest payment first.
    const paid = await admin
      .post(`/api/deals/${deal.id}/payments`)
      .send(pay(25_000))
      .expect(201);
    expect((paid.body as Deal).paymentSchedules.map((s) => s.status)).toEqual([
      'PAID',
      'PARTIAL',
      'PENDING',
    ]);

    // Changing it: 5 000 of the second is paid, 25 000 is left on the deal.
    const [first, second, third] = (paid.body as Deal).paymentSchedules;
    const short2 = await admin
      .put(url)
      .send({ rows: [{ id: second.id, ...row('2099-04-10', 7_499.5) }] })
      .expect(409);
    expect(short2.body.code).toBe('schedule.totalMismatch');
    // The part-paid one can't be dropped, nor the paid one changed.
    for (const rows of [
      [{ id: third.id, ...row('2099-09-01', 25_000) }],
      [{ id: first.id, ...row('2099-01-15', 25_000) }],
    ]) {
      const stale = await admin.put(url).send({ rows }).expect(409);
      expect(stale.body.code).toBe('schedule.changed');
    }

    const edit = async (rows: unknown[]) =>
      (await admin.put(url).send({ rows }).expect(200)).body as Deal;
    let edited = await edit([
      { id: second.id, ...row('2099-05-10', 6_000) },
      row('2099-07-01', 14_000),
      row('2099-06-01', 10_000),
    ]);
    expect(edited.paymentSchedules.map((s) => [s.amount, s.status])).toEqual([
      [20_000, 'PAID'],
      [6_000, 'PARTIAL'],
      [10_000, 'PENDING'],
      [14_000, 'PENDING'],
    ]);

    // Again, now that a removed installment holds an order number too.
    edited = await edit([
      { id: second.id, ...row('2099-05-10', 5_000) },
      row('2099-08-01', 25_000),
    ]);
    expect(edited.paymentSchedules.map((s) => s.status)).toEqual([
      'PAID',
      'PAID',
      'PENDING',
    ]);

    // Voiding the payment still takes it off the installments it covered.
    const voided = await admin
      .post(`/api/deals/${deal.id}/payments/${livePayments(edited)[0].id}/void`)
      .send({ reason: 'typed twice' })
      .expect(201);
    expect(
      (voided.body as Deal).paymentSchedules.map((s) => [s.amount, s.status]),
    ).toEqual([
      [20_000, 'PENDING'],
      [5_000, 'PENDING'],
      [25_000, 'PENDING'],
    ]);
  });

  it('a deposit taken at booking can be refunded after cancellation', async () => {
    const deal = await reserve(admin, unitB, ALPHA.clients.complete.id, price, {
      deposit: 3_000,
      depositPaymentMethod: 'CASH',
    });

    let body = (await admin.get(`/api/deals/${deal.id}`).expect(200))
      .body as Deal;
    expect(net(body)).toBe(3_000);

    await admin
      .post(`/api/deals/${deal.id}/cancel`)
      .send({ reason: 'Bank declined the mortgage' })
      .expect(201);

    // No new money on a cancelled deal...
    await admin
      .post(`/api/deals/${deal.id}/payments`)
      .send(pay(100))
      .expect(409);

    // ...but the deposit goes back.
    const res = await admin
      .post(`/api/deals/${deal.id}/payments`)
      .send(pay(3_000, 'REFUND'))
      .expect(201);
    body = res.body as Deal;
    expect(body.status).toBe('CANCELLED');
    expect(net(body)).toBe(0);
  });

  it('takes money in another currency at a rate and credits the company currency', async () => {
    // unitB is free again: its deal above was cancelled.
    const deal = await activeDeal(
      admin,
      unitB,
      ALPHA.clients.complete.id,
      price,
    );

    // Alpha keeps its books in KGS; the client hands over 100 USD,
    // credited as 8 750 KGS.
    const res = await finance
      .post(`/api/deals/${deal.id}/payments`)
      .send({ ...pay(8_750), receivedCurrency: 'USD', receivedAmount: 100 })
      .expect(201);
    const [payment] = livePayments(res.body as Deal);
    expect(payment).toMatchObject({
      amount: 8_750,
      receivedCurrency: 'USD',
      receivedAmount: 100,
    });
    expect(payment.exchangeRate).toBeCloseTo(100 / 8_750, 8);
    expect(net(res.body as Deal)).toBe(8_750);

    // The company's own currency, or half a pair, is refused.
    await finance
      .post(`/api/deals/${deal.id}/payments`)
      .send({ ...pay(100), receivedCurrency: 'KGS', receivedAmount: 100 })
      .expect(400);
    await finance
      .post(`/api/deals/${deal.id}/payments`)
      .send({ ...pay(100), receivedCurrency: 'USD' })
      .expect(400);

    // The form suggests the rate used last.
    const rates = await finance.get('/api/payments/exchange-rates').expect(200);
    expect(rates.body.companyCurrency).toBe('KGS');
    const usd = rates.body.currencies.find(
      (c: { code: string }) => c.code === 'USD',
    );
    expect(usd.lastRate).toBeCloseTo(100 / 8_750, 8);
    expect(
      rates.body.currencies.map((c: { code: string }) => c.code),
    ).not.toContain('KGS');

    // The register totals what is physically in the till per currency.
    const register = await finance
      .get('/api/payments')
      .query({ search: deal.dealNumber })
      .expect(200);
    expect(register.body.items[0]).toMatchObject({
      receivedCurrency: 'USD',
      receivedAmount: 100,
    });
    expect(register.body.totals.byReceivedCurrency).toEqual([
      { currency: 'USD', receivedAmount: 100, amount: 8_750 },
    ]);
  });
});
