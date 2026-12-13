import { ALPHA, BETA, UNITS, alphaUnit } from './fixtures';
import { as, createE2eApp, Deal, E2eApp, login, reserve, today } from './app';

const [unitId] = UNITS.coBuyers.map(alphaUnit);
const main = ALPHA.clients.complete.id;
const partner = ALPHA.clients.incomplete.id;

type WithBuyers = Deal & {
  coBuyers: {
    sharePercent: number | null;
    client: { id: string; fullName: string };
  }[];
};

describe('Co-buyers on a deal (e2e)', () => {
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

  it('names co-buyers with shares, checks their documents and fixes them at signing', async () => {
    const deal = await reserve(admin, unitId, main, ALPHA.unitPrice);
    const url = `/api/deals/${deal.id}/co-buyers`;

    // Bad lists are refused: the main buyer again, a twice-listed client,
    // shares on some only, shares that leave nothing for the main buyer,
    // a client of another company.
    await admin
      .put(url)
      .send({ coBuyers: [{ clientId: main }] })
      .expect(400);
    await admin
      .put(url)
      .send({ coBuyers: [{ clientId: partner }, { clientId: partner }] })
      .expect(400);
    await admin
      .put(url)
      .send({ coBuyers: [{ clientId: partner, sharePercent: 100 }] })
      .expect(400);
    await admin
      .put(url)
      .send({ coBuyers: [{ clientId: BETA.clients.complete.id }] })
      .expect(400);
    // Someone without deals.manage can't.
    await finance
      .put(url)
      .send({ coBuyers: [{ clientId: partner }] })
      .expect(403);

    const res = await admin
      .put(url)
      .send({ coBuyers: [{ clientId: partner, sharePercent: 50 }] })
      .expect(200);
    const body = res.body as WithBuyers;
    expect(body.coBuyers).toEqual([
      expect.objectContaining({
        sharePercent: 50,
        client: expect.objectContaining({ id: partner }),
      }),
    ]);

    // Found by the co-buyer's name, and listed on their card.
    const found = await admin
      .get('/api/deals')
      .query({ search: ALPHA.clients.incomplete.fullName })
      .expect(200);
    expect((found.body.items as { id: string }[]).map((d) => d.id)).toContain(
      deal.id,
    );
    const card = await admin.get(`/api/clients/${partner}`).expect(200);
    expect(card.body.coBuyerDeals).toEqual([
      expect.objectContaining({ id: deal.id, sharePercent: 50 }),
    ]);

    // The co-buyer has no passport: the contract can't be signed yet.
    const refused = await admin
      .post(`/api/deals/${deal.id}/sign-contract`)
      .send({ contractNumber: 'E2E-CB', contractDate: today() })
      .expect(422);
    expect(refused.body).toMatchObject({
      missing: expect.arrayContaining(['passport']),
      clientId: partner,
    });

    // Without the co-buyer it signs, and after that buyers are fixed.
    await admin.put(url).send({ coBuyers: [] }).expect(200);
    await admin
      .post(`/api/deals/${deal.id}/sign-contract`)
      .send({ contractNumber: 'E2E-CB', contractDate: today() })
      .expect(201);
    await admin
      .put(url)
      .send({ coBuyers: [{ clientId: partner }] })
      .expect(409);
  });
});
