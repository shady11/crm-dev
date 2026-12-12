import { ALPHA, BETA, UNITS, alphaUnit } from './fixtures';
import { as, createE2eApp, E2eApp, http, login } from './app';

const [unitId] = UNITS.card.map(alphaUnit);

// The smallest valid PNG: one transparent pixel.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64',
);

describe('Unit card details and layouts (e2e)', () => {
  let app: E2eApp;
  let admin: ReturnType<typeof as>;
  let manager: ReturnType<typeof as>;
  let adminToken: string;

  beforeAll(async () => {
    app = await createE2eApp();
    adminToken = await login(app, ALPHA.users.admin.email);
    admin = as(app, adminToken);
    manager = as(app, await login(app, ALPHA.users.manager.email));
  });

  afterAll(async () => {
    await app.close();
  });

  it('uploads a layout and shows it on a unit with its details', async () => {
    const created = await http(app)
      .post(`/api/projects/${ALPHA.projectId}/layouts`)
      .set({ Authorization: `Bearer ${adminToken}` })
      .field('name', '2B')
      .attach('image', PNG, { filename: 'plan.png', contentType: 'image/png' })
      .expect(201);
    expect(created.body).toMatchObject({ name: '2B', hasImage: true });
    const layoutId = created.body.id as string;

    // Names are unique in a project, whatever the case.
    await http(app)
      .post(`/api/projects/${ALPHA.projectId}/layouts`)
      .set({ Authorization: `Bearer ${adminToken}` })
      .field('name', '2b')
      .expect(400);

    await admin
      .patch(`/api/units/${unitId}`)
      .send({
        layoutId,
        finishing: 'WHITE_BOX',
        views: ['MOUNTAINS', 'PARK'],
        ceilingHeight: 2.8,
        balconyArea: 4.5,
        cadastralNumber: ' 1-02-03 ',
      })
      .expect(200);

    const unit = await manager.get(`/api/units/${unitId}`).expect(200);
    expect(unit.body).toMatchObject({
      finishing: 'WHITE_BOX',
      views: ['MOUNTAINS', 'PARK'],
      ceilingHeight: '2.8',
      balconyArea: '4.5',
      cadastralNumber: '1-02-03',
      layout: { id: layoutId, name: '2B', hasImage: true },
    });

    const image = await manager
      .get(`/api/layouts/${layoutId}/image`)
      .expect(200);
    expect(image.headers['content-type']).toBe('image/png');

    const list = await manager
      .get(`/api/projects/${ALPHA.projectId}/layouts`)
      .expect(200);
    expect(list.body).toEqual([
      { id: layoutId, name: '2B', hasImage: true, unitsCount: 1 },
    ]);

    // Clearing a value.
    await admin
      .patch(`/api/units/${unitId}`)
      .send({ finishing: null, views: [] })
      .expect(200);
    const cleared = await admin.get(`/api/units/${unitId}`).expect(200);
    expect(cleared.body).toMatchObject({ finishing: null, views: [] });

    // Deleting the layout unlinks the unit.
    await admin.delete(`/api/layouts/${layoutId}`).expect(200);
    const unlinked = await admin.get(`/api/units/${unitId}`).expect(200);
    expect(unlinked.body.layout).toBeNull();
  });

  it('filters the chessboard by finishing and view', async () => {
    await admin
      .patch(`/api/units/${unitId}`)
      .send({ finishing: 'FINISHED', views: ['CITY'] })
      .expect(200);
    const units = (body: {
      blocks: { entrances: { floors: { units: { id: string }[] }[] }[] }[];
    }) =>
      body.blocks.flatMap((b) =>
        b.entrances.flatMap((e) => e.floors.flatMap((f) => f.units)),
      );

    const byFinishing = await admin
      .get(`/api/projects/${ALPHA.projectId}/chessboard?finishing=FINISHED`)
      .expect(200);
    expect(units(byFinishing.body).map((u) => u.id)).toEqual([unitId]);

    const byView = await admin
      .get(`/api/projects/${ALPHA.projectId}/chessboard?view=MOUNTAINS`)
      .expect(200);
    expect(units(byView.body)).toEqual([]);
  });

  it('refuses bad details, wrong-project layouts and other companies', async () => {
    await admin
      .patch(`/api/units/${unitId}`)
      .send({ finishing: 'GOLD' })
      .expect(400);
    await admin
      .patch(`/api/units/${unitId}`)
      .send({ ceilingHeight: 40 })
      .expect(400);
    await admin
      .patch(`/api/units/${unitId}`)
      .send({ layoutId: '00000000-0000-4000-8000-999999999999' })
      .expect(400);

    // A sales manager sees layouts but doesn't manage them.
    await http(app)
      .post(`/api/projects/${ALPHA.projectId}/layouts`)
      .set({
        Authorization: `Bearer ${await login(app, ALPHA.users.manager.email)}`,
      })
      .field('name', 'X')
      .expect(403);

    await admin.get(`/api/projects/${BETA.projectId}/layouts`).expect(404);
  });
});
