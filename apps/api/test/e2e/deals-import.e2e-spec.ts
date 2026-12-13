import { ALPHA, UNITS, alphaUnit } from './fixtures';
import { as, createE2eApp, E2eApp, login } from './app';

type Issue = {
  row: number;
  codes: { code: string; params?: Record<string, string | number> }[];
};
type ImportResult = {
  preview: boolean;
  created: number;
  clientsCreated: number;
  failed: number;
  errors: Issue[];
  warnings: Issue[];
};
type Listed = {
  id: string;
  status: string;
  unit: { id: string; status: string };
};
type Details = {
  status: string;
  salePrice: number;
  contractNumber: string | null;
  manager: { email: string } | null;
  payments: { amount: number; paymentType: string; paidAt: string }[];
  paymentSchedules: { amount: number; status: string }[];
};

const [reserved, installments, completed] = UNITS.dealsImport.map(alphaUnit);
const project = 'Alpha Residence';
const csv = (lines: string[]) => Buffer.from(lines.join('\n'), 'utf8');
const codesOf = (issues: Issue[]) =>
  issues.map((i) => [i.row, i.codes.map((c) => c.code)]);

describe('Deals import (e2e)', () => {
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

  // A booking for a known client, a deal in installments for a new buyer
  // with its schedule already behind, a finished sale, and rows that can't go.
  const file = csv([
    'Проект;Блок;Квартира;Телефон;ФИО;Цена продажи;Статус;Номер договора;Дата договора;Оплачено;Дата оплаты;Способ оплаты;Осталось платежей;Дата следующего платежа;Менеджер',
    `${project};A;112;0700 100 001;;50 000;Бронь;;;5 000;;Наличные;;;`,
    `${project};A;113;+996 700 900 111;Imported Buyer;48000;Рассрочка;ДКП-1;01.02.2026;12000;01.02.2026;Безнал;6;01.03.2026;${ALPHA.users.manager.email}`,
    `${project};A;114;0700 100 002;;50000;Завершена;ДКП-2;10.02.2026;50000;;;;;`,
    `Nope;A;112;0700 100 001;;50000;Бронь;;;;;;;;`,
    `${project};A;999;0700 100 001;;50000;Бронь;;;;;;;;`,
    `${project};A;112;0700 100 002;;50000;Бронь;;;;;;;;`,
    `${project};A;101;0700 100 002;;50000;Договор;;;;;;;;`,
  ]);

  it('previews without saving, then books, sells and schedules', async () => {
    const preview = await admin
      .post('/api/deals/import?preview=true')
      .attach('file', file, 'deals.csv')
      .expect(201);
    const p = preview.body as ImportResult;
    expect(p).toMatchObject({
      preview: true,
      created: 3,
      clientsCreated: 1,
      failed: 4,
    });
    expect(codesOf(p.errors)).toEqual([
      [5, ['projectNotFound']],
      [6, ['unitNotFound']],
      [7, ['unitInFile']],
      [8, ['contractRequired']],
    ]);
    expect(codesOf(p.warnings)).toEqual([
      [3, ['clientCreated', 'overdueInstallments']],
    ]);
    const unit = await admin.get(`/api/units/${installments}`).expect(200);
    expect((unit.body as { status: string }).status).toBe('AVAILABLE');

    const res = await admin
      .post('/api/deals/import')
      .attach('file', file, 'deals.csv')
      .expect(201);
    expect(res.body).toMatchObject({
      preview: false,
      created: 3,
      clientsCreated: 1,
      failed: 4,
    });

    const list = await admin
      .get(`/api/deals?projectId=${ALPHA.projectId}&limit=100`)
      .expect(200);
    const items = (list.body as { items: Listed[] }).items;
    const byUnit = (id: string) => items.find((d) => d.unit.id === id);
    expect([reserved, installments, completed].map(byUnit)).toMatchObject([
      { status: 'RESERVED', unit: { status: 'RESERVED' } },
      { status: 'ACTIVE', unit: { status: 'SOLD' } },
      { status: 'COMPLETED', unit: { status: 'SOLD' } },
    ]);

    const deal = await admin
      .get(`/api/deals/${byUnit(installments).id}`)
      .expect(200);
    const d = deal.body as Details;
    expect(d).toMatchObject({
      salePrice: 48_000,
      contractNumber: 'ДКП-1',
      manager: { email: ALPHA.users.manager.email },
    });
    expect(d.payments).toMatchObject([
      { amount: 12_000, paymentType: 'INSTALLMENT' },
    ]);
    expect(d.payments[0].paidAt.slice(0, 10)).toBe('2026-02-01');
    expect(d.paymentSchedules).toHaveLength(6);
    expect(d.paymentSchedules.reduce((s, r) => s + r.amount, 0)).toBe(36_000);
    expect(d.paymentSchedules.every((r) => r.status === 'OVERDUE')).toBe(true);

    // Booked units are no longer free: the same file again imports nothing.
    const again = await admin
      .post('/api/deals/import?preview=true')
      .attach('file', file, 'deals.csv')
      .expect(201);
    expect(again.body).toMatchObject({ created: 0, failed: 7 });
  });

  it('needs every right the steps it replaces need', async () => {
    await manager
      .post('/api/deals/import?preview=true')
      .attach('file', file, 'deals.csv')
      .expect(403);
    await finance
      .post('/api/deals/import?preview=true')
      .attach('file', file, 'deals.csv')
      .expect(403);
  });

  it('names missing columns and serves a sample', async () => {
    const res = await admin
      .post('/api/deals/import?preview=true')
      .attach('file', csv(['Проект;Квартира', `${project};112`]), 'd.csv')
      .expect(400);
    expect(res.body).toMatchObject({
      code: 'columnsMissing',
      missing: ['clientPhone', 'salePrice', 'status'],
    });

    const sample = await admin
      .get('/api/deals/import-sample?lang=ru')
      .buffer(true)
      .expect(200);
    expect(sample.headers['content-type']).toContain('spreadsheetml');
  });
});
