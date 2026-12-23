import { Test } from '@nestjs/testing';
import { NestExpressApplication } from '@nestjs/platform-express';
import * as request from 'supertest';
import { AppModule } from '@/app.module';
import { configureApp } from '@/app.setup';
import { todayAsDate } from '@/common/utils/day-bounds.util';
import { COMPANY_TIME_ZONE, PASSWORD } from './fixtures';

export type E2eApp = NestExpressApplication;

/** The real AppModule over HTTP, configured exactly as main.ts does. */
export async function createE2eApp(): Promise<E2eApp> {
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();

  const app = moduleRef.createNestApplication<NestExpressApplication>({
    logger: ['error', 'warn'],
  });
  configureApp(app);
  await app.init();
  return app;
}

export function http(app: E2eApp) {
  return request(app.getHttpServer());
}

export async function login(
  app: E2eApp,
  email: string,
  password = PASSWORD,
): Promise<string> {
  const res = await http(app).post('/api/auth/login').send({ email, password });
  if (res.status !== 201) {
    throw new Error(
      `login as ${email} failed: ${res.status} ${JSON.stringify(res.body)}`,
    );
  }
  return (res.body as { accessToken: string }).accessToken;
}

/** A supertest agent bound to one user's token. */
export function as(app: E2eApp, token: string) {
  const auth = { Authorization: `Bearer ${token}` };
  return {
    get: (url: string) => http(app).get(url).set(auth),
    post: (url: string) => http(app).post(url).set(auth),
    patch: (url: string) => http(app).patch(url).set(auth),
    put: (url: string) => http(app).put(url).set(auth),
    delete: (url: string) => http(app).delete(url).set(auth),
  };
}

// The day it is for the seeded companies, not in UTC: the API checks dates
// against the company's own day, which starts six hours earlier in Bishkek.
const companyDay = () => todayAsDate(COMPANY_TIME_ZONE);

export const today = () => companyDay().toISOString().slice(0, 10);

export const tomorrow = () => {
  const day = companyDay();
  day.setUTCDate(day.getUTCDate() + 1);
  return day.toISOString().slice(0, 10);
};

type Agent = ReturnType<typeof as>;

/** Books a unit at list price (less any discount) and returns the deal. */
export async function reserve(
  agent: Agent,
  unitId: string,
  clientId: string,
  listPrice: number,
  extra: Record<string, unknown> = {},
) {
  const discountPercent = (extra.discountPercent as number | undefined) ?? 0;
  const res = await agent.post('/api/deals/reserve').send({
    unitId,
    clientId,
    salePrice: listPrice - (listPrice * discountPercent) / 100,
    ...extra,
  });
  if (res.status !== 201) {
    throw new Error(
      `reserve ${unitId} failed: ${res.status} ${JSON.stringify(res.body)}`,
    );
  }
  return res.body as Deal;
}

/** Reserve → sign → activate: a deal ready to take payments. */
export async function activeDeal(
  agent: Agent,
  unitId: string,
  clientId: string,
  listPrice: number,
) {
  const deal = await reserve(agent, unitId, clientId, listPrice);
  await agent
    .post(`/api/deals/${deal.id}/sign-contract`)
    .send({ contractNumber: `C-${deal.dealNumber}`, contractDate: today() })
    .expect(201);
  const res = await agent.post(`/api/deals/${deal.id}/activate`).expect(201);
  return res.body as Deal;
}

export type Deal = {
  id: string;
  dealNumber: string;
  status: string;
  salePrice: number;
  companyId: string;
  discountApprovalStatus: string | null;
  unit: { id: string; status: string };
  payments: {
    id: string;
    amount: number;
    paymentType: string;
    receiptNumber: string | null;
    receivedAmount?: number | null;
    receivedCurrency?: string | null;
    exchangeRate?: number | null;
    deletedAt: string | null;
  }[];
  paymentSchedules: {
    id: string;
    amount: number;
    paidAmount: number;
    status: string;
  }[];
};
