import { JwtService } from '@nestjs/jwt';
import { ALPHA, PASSWORD } from './fixtures';
import { as, createE2eApp, E2eApp, http, login } from './app';

describe('Auth (e2e)', () => {
  let app: E2eApp;

  beforeAll(async () => {
    app = await createE2eApp();
  });

  afterAll(async () => {
    await app.close();
  });

  it('signs in with the right password and returns the user', async () => {
    const res = await http(app)
      .post('/api/auth/login')
      .send({ email: ALPHA.users.admin.email, password: PASSWORD })
      .expect(201);

    expect(res.body.accessToken).toEqual(expect.any(String));

    const me = await as(app, res.body.accessToken)
      .get('/api/auth/me')
      .expect(200);
    expect(me.body).toMatchObject({
      id: ALPHA.users.admin.id,
      email: ALPHA.users.admin.email,
      companyId: ALPHA.companyId,
    });
  });

  it('refuses a wrong password and an unknown email alike', async () => {
    await http(app)
      .post('/api/auth/login')
      .send({ email: ALPHA.users.finance.email, password: 'wrong-Passw0rd' })
      .expect(401);
    await http(app)
      .post('/api/auth/login')
      .send({ email: 'nobody@alpha.test', password: PASSWORD })
      .expect(401);
  });

  it('refuses requests without a token or with a forged one', async () => {
    await http(app).get('/api/auth/me').expect(401);
    await as(app, 'not-a-jwt').get('/api/auth/me').expect(401);

    const forged = await new JwtService({ secret: 'someone-elses' }).signAsync({
      id: ALPHA.users.admin.id,
      companyId: ALPHA.companyId,
    });
    await as(app, forged).get('/api/auth/me').expect(401);
  });

  it('refresh issues a new working token that keeps the original sign-in time', async () => {
    const token = await login(app, ALPHA.users.admin.email);
    const jwt = new JwtService({ secret: process.env.JWT_SECRET });
    const original = jwt.decode<{ authTime: number }>(token);

    // A token is only distinguishable from its successor once `iat` moves.
    await new Promise((resolve) => setTimeout(resolve, 1100));

    const res = await as(app, token).post('/api/auth/refresh').expect(200);
    const refreshed: string = res.body.accessToken;
    expect(refreshed).not.toEqual(token);

    const decoded = jwt.decode<{ authTime: number; iat: number }>(refreshed);
    expect(decoded.authTime).toBe(original.authTime);

    await as(app, refreshed).get('/api/auth/me').expect(200);
  });

  it('will not refresh a sign-in older than MAX_SESSION_DAYS', async () => {
    const jwt = new JwtService({ secret: process.env.JWT_SECRET });
    const token = await login(app, ALPHA.users.admin.email);
    const payload = jwt.decode<Record<string, unknown>>(token);
    delete payload.iat;
    delete payload.exp;

    const thirtyOneDaysAgo = Math.floor(Date.now() / 1000) - 31 * 24 * 3600;
    const stale = await jwt.signAsync(
      { ...payload, authTime: thirtyOneDaysAgo },
      { expiresIn: '1h' },
    );

    await as(app, stale).post('/api/auth/refresh').expect(401);
    await as(app, stale).get('/api/auth/me').expect(401);
  });

  it('changing the password signs out tokens issued before it', async () => {
    const { email } = ALPHA.users.rotating;
    const oldToken = await login(app, email);

    // Revocation allows 2 s of clock skew, so the old token must be older.
    await new Promise((resolve) => setTimeout(resolve, 2500));
    await as(app, oldToken)
      .patch('/api/auth/me/password')
      .send({ currentPassword: PASSWORD, newPassword: 'Rotated-Passw0rd' })
      .expect(200);

    await as(app, oldToken).get('/api/auth/me').expect(401);
    await http(app)
      .post('/api/auth/login')
      .send({ email, password: PASSWORD })
      .expect(401);
    const newToken = await login(app, email, 'Rotated-Passw0rd');
    await as(app, newToken).get('/api/auth/me').expect(200);
  });
});
