import { ALPHA, BETA } from './fixtures';
import { as, createE2eApp, E2eApp, login } from './app';

type ImportResult = {
  preview: boolean;
  created: number;
  updated: number;
  unchanged: number;
  failed: number;
  errors: { row: number; codes: { code: string }[] }[];
};

const csv = (lines: string[]) => Buffer.from(lines.join('\n'), 'utf8');

describe('Clients import (e2e)', () => {
  let app: E2eApp;
  let admin: ReturnType<typeof as>;
  let finance: ReturnType<typeof as>;
  let beta: ReturnType<typeof as>;

  beforeAll(async () => {
    app = await createE2eApp();
    admin = as(app, await login(app, ALPHA.users.admin.email));
    finance = as(app, await login(app, ALPHA.users.finance.email));
    beta = as(app, await login(app, BETA.users.admin.email));
  });

  afterAll(async () => {
    await app.close();
  });

  // Russian headers, a known client by phone (written differently),
  // a new one, a twice-listed phone and a broken PIN.
  const file = csv([
    'ФИО;Телефон;Адрес;ПИН',
    'Aibek Complete;0700 100 001;Bishkek, Chui 1;',
    'Import New;+996 700 900 001;;',
    'Import Twin;+996700900001;;',
    'Broken Pin;+996700900002;;123',
  ]);

  it('previews without saving, then creates new clients and fills only blanks', async () => {
    const preview = await admin
      .post('/api/clients/import?preview=true')
      .attach('file', file, 'clients.csv')
      .expect(201);
    const p = preview.body as ImportResult;
    expect(p).toMatchObject({
      preview: true,
      created: 1,
      updated: 1,
      failed: 2,
    });
    expect(p.errors.map((e) => [e.row, e.codes.map((c) => c.code)])).toEqual([
      [4, ['duplicateInFile']],
      [5, ['pinInvalid']],
    ]);
    const none = await admin.get('/api/clients?search=Import New').expect(200);
    expect(JSON.stringify(none.body)).not.toContain('Import New');

    const res = await admin
      .post('/api/clients/import')
      .attach('file', file, 'clients.csv')
      .expect(201);
    expect(res.body).toMatchObject({ preview: false, created: 1, updated: 1 });

    const known = await admin
      .get(`/api/clients/${ALPHA.clients.complete.id}`)
      .expect(200);
    expect(known.body).toMatchObject({
      fullName: ALPHA.clients.complete.fullName,
      address: 'Bishkek, Chui 1',
      pin: '21234567890123',
    });

    // Running the same file again changes nothing.
    const again = await admin
      .post('/api/clients/import')
      .attach('file', file, 'clients.csv')
      .expect(201);
    expect(again.body).toMatchObject({ created: 0, updated: 0, unchanged: 2 });
  });

  // A preview, so Beta's client list stays as the isolation spec expects.
  it('keeps phones per company and refuses users who cannot create clients', async () => {
    const res = await beta
      .post('/api/clients/import?preview=true')
      .attach(
        'file',
        csv(['Full name,Phone', 'Beta Twin,+996700100001']),
        'c.csv',
      )
      .expect(201);
    expect(res.body).toMatchObject({ created: 1, updated: 0 });

    await finance
      .post('/api/clients/import')
      .attach('file', file, 'clients.csv')
      .expect(403);
  });

  it('names missing columns and serves a sample', async () => {
    const res = await admin
      .post('/api/clients/import?preview=true')
      .attach('file', csv(['Name;Email', 'x;y@z.kg']), 'c.csv')
      .expect(400);
    expect(res.body).toMatchObject({
      code: 'columnsMissing',
      missing: ['phone'],
    });

    const sample = await admin
      .get('/api/clients/import-sample?lang=ru')
      .buffer(true)
      .expect(200);
    expect(sample.headers['content-type']).toContain('spreadsheetml');
  });
});
