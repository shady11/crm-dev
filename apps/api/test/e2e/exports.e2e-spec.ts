import * as ExcelJS from 'exceljs';
import { ALPHA, BETA, UNITS, alphaUnit } from './fixtures';
import { activeDeal, as, createE2eApp, E2eApp, login, today } from './app';

const [unit] = UNITS.exports.map(alphaUnit);
const XLSX =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** Plain text of a cell, whether it holds a value, a date or rich text. */
function cellText(value: unknown): string {
  if (value == null) return '';
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'string') return value;
  // Numbers come out as digits; rich text and formulas as their JSON.
  return JSON.stringify(value);
}

/** Every cell of every sheet as text, one array per row. */
async function readWorkbook(bytes: Buffer): Promise<string[][]> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(bytes as unknown as ExcelJS.Buffer);
  const rows: string[][] = [];
  workbook.eachSheet((sheet) =>
    sheet.eachRow((row) => {
      const values = row.values as unknown[];
      rows.push(values.slice(1).map(cellText));
    }),
  );
  return rows;
}

describe('Excel exports (e2e)', () => {
  let app: E2eApp;
  let admin: ReturnType<typeof as>;
  let dealNumber: string;

  // Sends the file as bytes instead of letting supertest guess a parser.
  const download = (agent: ReturnType<typeof as>, url: string) =>
    agent
      .get(url)
      .buffer(true)
      .parse((res, done) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => done(null, Buffer.concat(chunks)));
      });

  beforeAll(async () => {
    app = await createE2eApp();
    admin = as(app, await login(app, ALPHA.users.admin.email));

    const deal = await activeDeal(
      admin,
      unit,
      ALPHA.clients.complete.id,
      ALPHA.unitPrice,
    );
    dealNumber = deal.dealNumber;
    await admin
      .post(`/api/deals/${deal.id}/payments`)
      .send({
        amount: 12_345,
        paymentType: 'INSTALLMENT',
        paymentMethod: 'BANK_TRANSFER',
        paidAt: today(),
        reference: 'E2E-EXPORT-REF',
      })
      .expect(201);
  });

  afterAll(async () => {
    await app.close();
  });

  it('exports the payments register as a real workbook', async () => {
    const res = await download(
      admin,
      `/api/payments/export?from=${today()}&to=${today()}`,
    ).expect(200);

    expect(res.headers['content-type']).toContain(XLSX);
    expect(res.headers['content-disposition']).toContain(
      `payments-${today()}_${today()}.xlsx`,
    );

    const rows = await readWorkbook(res.body as Buffer);
    const row = rows.find((r) => r.includes('E2E-EXPORT-REF'));
    expect(row).toBeDefined();
    expect(row).toEqual(expect.arrayContaining([dealNumber]));
    expect(row.some((cell) => cell.includes('12345'))).toBe(true);
  });

  it('exports receivables and the sales funnel', async () => {
    const receivables = await download(
      admin,
      '/api/payments/receivables/export',
    ).expect(200);
    expect(receivables.headers['content-type']).toContain(XLSX);
    const rows = await readWorkbook(receivables.body as Buffer);
    expect(rows.some((r) => r.includes(dealNumber))).toBe(true);

    const funnel = await download(admin, '/api/dashboard/funnel/export').expect(
      200,
    );
    expect(funnel.headers['content-type']).toContain(XLSX);
    expect((await readWorkbook(funnel.body as Buffer)).length).toBeGreaterThan(
      1,
    );
  });

  it('honours the plan: a company without excel_export is refused', async () => {
    const beta = as(app, await login(app, BETA.users.admin.email));

    const res = await beta.get('/api/payments/export').expect(403);
    expect(res.body.code).toBe('PLAN_FEATURE_UNAVAILABLE');
    await beta.get('/api/payments/receivables/export').expect(403);
    await beta.get('/api/dashboard/funnel/export').expect(403);

    // The on-screen register stays available on that plan.
    await beta.get('/api/payments').expect(200);
  });
});
