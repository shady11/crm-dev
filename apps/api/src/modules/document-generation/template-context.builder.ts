import { Company, Prisma } from '@/generated/prisma/client';
import { DEAL_DETAILS_INCLUDE } from '@/modules/deals/deal.constants';
import { documentFormatter, documentLanguage } from './document-language';

type DealWithDetails = Prisma.DealGetPayload<{
  include: typeof DEAL_DETAILS_INCLUDE;
}>;

/**
 * The token vocabulary a DocumentTemplate's bodyHtml can reference (see
 * default-templates.ts for the full set in use). Values are pre-formatted
 * strings, not raw Decimal/Date objects — templates stay plain
 * {{company.legalName}}-style placeholders with no Handlebars helpers to
 * teach a non-engineer template author.
 */
export interface TemplateContext {
  company: {
    name: string;
    legalName: string;
    address: string;
    phone: string;
    taxId: string;
    signatoryName: string;
    signatoryTitle: string;
    currency: string;
    // E2E-22: where the client pays.
    bankName: string;
    bankAccount: string;
    bankBic: string;
  };
  project: {
    name: string;
    address: string;
    /** Planned handover, formatted; empty when not set. */
    handoverDate: string;
  };
  deal: {
    dealNumber: string;
    status: string;
    financingType: string;
    /** E2E-22: "yes" for cash, paid in one sum; empty: by the schedule annex. */
    paysInFull: string;
    listPrice: string;
    salePrice: string;
    discountAmount: string;
    discountPercent: string;
    deposit: string;
    reservedAt: string;
    reservationExpiresAt: string;
    contractNumber: string;
    contractDate: string;
    note: string;
  };
  client: TemplateBuyer;
  /**
   * Everyone buying, the client first then the co-buyers, for contracts
   * that list them all. With one buyer it holds just the client.
   */
  buyers: TemplateBuyer[];
  /** The co-buyers alone; empty for a deal with one buyer. */
  coBuyers: TemplateBuyer[];
  /**
   * How the unit is owned once there is more than one buyer: "shared"
   * (each holds a share, buyers[].share) or "joint"; '' with one buyer.
   */
  ownership: {
    shared: string;
    joint: string;
  };
  unit: {
    number: string;
    type: string;
    rooms: string;
    area: string;
    projectName: string;
    blockName: string;
    entranceName: string;
    floorNumber: string;
    layout: string;
    finishing: string;
    views: string;
    ceilingHeight: string;
    balconyArea: string;
    cadastralNumber: string;
  };
  manager: {
    fullName: string;
    phone: string;
    email: string;
  };
  schedule: {
    rows: Array<{ order: number; dueDate: string; amount: string }>;
    /** E2E-5: what the schedule asks for in all, and what was paid before it. */
    total: string;
    paidBefore: string;
  };
  today: string;
}

export type TemplateBuyer = {
  fullName: string;
  phone: string;
  email: string;
  passport: string;
  pin: string;
  address: string;
  /** Ownership share, "50" (percent), when the buyers hold shares. */
  share: string;
};

export function buildTemplateContext(
  deal: DealWithDetails,
  company: Company,
): TemplateContext {
  const currency = company.currency ?? undefined;
  // E2E-3: values print in the company's document language.
  const f = documentFormatter(documentLanguage(company.locale));
  const money = f.money;
  const date = f.date;

  // Shares, when set, are on the co-buyers; the client holds the rest.
  const shared = deal.coBuyers.some((b) => b.sharePercent != null);
  const coBuyerShares = deal.coBuyers.reduce(
    (sum, b) => sum + Number(b.sharePercent ?? 0),
    0,
  );
  const buyerOf = (
    c: DealWithDetails['client'],
    share: number | null,
  ): TemplateBuyer => ({
    fullName: c.fullName,
    phone: c.phone,
    email: c.email ?? '',
    passport: c.passport ?? '',
    pin: c.pin ?? '',
    address: c.address ?? '',
    share: shared && share != null ? f.number(share) : '',
  });
  const buyers = [
    buyerOf(deal.client, Math.round((100 - coBuyerShares) * 100) / 100),
    ...deal.coBuyers.map((b) =>
      buyerOf(b.client, b.sharePercent == null ? null : Number(b.sharePercent)),
    ),
  ];

  return {
    company: {
      name: company.name,
      legalName: company.legalName ?? company.name,
      address: company.address ?? '',
      phone: company.phone ?? '',
      taxId: company.taxId ?? '',
      signatoryName: company.signatoryName ?? '',
      signatoryTitle: company.signatoryTitle ?? '',
      currency: currency ?? '',
      bankName: company.bankName ?? '',
      bankAccount: company.bankAccount ?? '',
      bankBic: company.bankBic ?? '',
    },
    project: {
      name: deal.project.name,
      address: deal.project.address ?? '',
      handoverDate: date(deal.project.handoverDate),
    },
    deal: {
      dealNumber: deal.dealNumber,
      status: f.dealStatus(deal.status),
      financingType: f.financing(deal.financingType),
      paysInFull: deal.financingType === 'CASH' ? 'yes' : '',
      listPrice: money(deal.listPrice, currency),
      salePrice: money(deal.salePrice, currency),
      // A Decimal zero is still an object, so test the number: no discount
      // leaves the line out instead of printing "-0.00".
      discountAmount:
        Number(deal.discountAmount ?? 0) > 0
          ? money(deal.discountAmount, currency)
          : '',
      discountPercent:
        Number(deal.discountPercent ?? 0) > 0
          ? f.number(deal.discountPercent)
          : '',
      deposit: deal.deposit ? money(deal.deposit, currency) : '',
      reservedAt: date(deal.reservedAt),
      reservationExpiresAt: date(deal.reservationExpiresAt),
      contractNumber: deal.contractNumber ?? '',
      contractDate: date(deal.contractDate),
      note: deal.note ?? '',
    },
    client: buyers[0],
    buyers,
    coBuyers: buyers.slice(1),
    ownership: {
      shared: shared ? 'yes' : '',
      joint: buyers.length > 1 && !shared ? 'yes' : '',
    },
    unit: {
      number: deal.unit.number,
      type: f.unitType(deal.unit.type),
      rooms: deal.unit.rooms != null ? String(deal.unit.rooms) : '',
      area: f.number(deal.unit.area),
      projectName: deal.project.name,
      blockName: deal.unit.block.name,
      entranceName: deal.unit.entrance.name,
      floorNumber: String(deal.unit.floor.number),
      layout: deal.unit.layout?.name ?? '',
      finishing: f.finishing(deal.unit.finishing),
      views: f.views(deal.unit.views),
      ceilingHeight: f.number(deal.unit.ceilingHeight),
      balconyArea: f.number(deal.unit.balconyArea),
      cadastralNumber: deal.unit.cadastralNumber ?? '',
    },
    manager: {
      fullName: deal.manager?.fullName ?? '',
      phone: deal.manager?.phone ?? '',
      email: deal.manager?.email ?? '',
    },
    schedule: scheduleContext(deal, f, currency),
    today: date(new Date()),
  };
}

/**
 * The schedule splits what was owed when it was made, so the sale price
 * less its total is what had been paid by then. That stays true when the
 * document is printed again after later payments.
 */
function scheduleContext(
  deal: DealWithDetails,
  f: ReturnType<typeof documentFormatter>,
  currency: string | undefined,
): TemplateContext['schedule'] {
  const rows = deal.paymentSchedules;
  if (rows.length === 0) return { rows: [], total: '', paidBefore: '' };
  const total = rows.reduce((sum, row) => sum + Number(row.amount), 0);
  const paidBefore = Number(deal.salePrice) - total;
  return {
    rows: rows.map((row) => ({
      order: row.order,
      dueDate: f.date(row.dueDate),
      amount: f.money(row.amount, currency),
    })),
    total: f.money(total, currency),
    paidBefore: paidBefore >= 0.01 ? f.money(paidBefore, currency) : '',
  };
}

type ReceiptPayment = Prisma.PaymentGetPayload<{
  include: { user: { select: { fullName: true } } };
}>;

/**
 * FIN-8: everything a PAYMENT_RECEIPT template can print - the deal's usual
 * context, the payment itself, and where the deal stands after it.
 */
export interface ReceiptTemplateContext extends TemplateContext {
  payment: {
    receiptNumber: string;
    date: string;
    amount: string;
    method: string;
    type: string;
    reference: string;
    note: string;
    receivedBy: string;
    /** FX: what was handed over in another currency, '' when none. */
    received: string;
    /** FX: the rate it was taken at, as "1 USD = 87.5 KGS"; '' when none. */
    exchangeRate: string;
  };
  totals: {
    paidToDate: string;
    remaining: string;
  };
}

export function buildReceiptContext(
  deal: DealWithDetails,
  company: Company,
  payment: ReceiptPayment,
): ReceiptTemplateContext {
  const base = buildTemplateContext(deal, company);
  const currency = company.currency ?? undefined;
  const f = documentFormatter(documentLanguage(company.locale));

  // Paid up to and including this payment, net of refunds before it, so a
  // receipt reprinted later still shows the balance as it was that day.
  // E2E-2: by calendar day, then by when each was recorded: a deposit taken
  // at reservation used to carry its time of day while form payments sit at
  // midnight, so a same-day deposit sorted after them and was left out.
  const day = (value: Date) => value.toISOString().slice(0, 10);
  const paidToDate = deal.payments
    .filter(
      (p) =>
        day(p.paidAt) < day(payment.paidAt) ||
        (day(p.paidAt) === day(payment.paidAt) &&
          p.createdAt <= payment.createdAt),
    )
    .reduce((sum, p) => sum + Number(p.amount), 0);

  return {
    ...base,
    payment: {
      receiptNumber: payment.receiptNumber ?? '',
      date: f.date(payment.paidAt),
      amount: f.money(payment.amount, currency),
      method: f.paymentMethod(payment.paymentMethod),
      type: f.paymentType(payment.paymentType),
      reference: payment.reference ?? '',
      note: payment.note ?? '',
      receivedBy: payment.user?.fullName ?? '',
      received:
        payment.receivedAmount != null && payment.receivedCurrency
          ? f.money(
              Math.abs(Number(payment.receivedAmount)),
              payment.receivedCurrency,
            )
          : '',
      exchangeRate:
        payment.exchangeRate != null && payment.receivedCurrency
          ? rateLabel(
              Number(payment.exchangeRate),
              currency ?? 'KGS',
              payment.receivedCurrency,
            )
          : '',
    },
    totals: {
      paidToDate: f.money(paidToDate, currency),
      remaining: f.money(
        Math.max(Number(deal.salePrice) - paidToDate, 0),
        currency,
      ),
    },
  };
}

/**
 * A rate written the way a cashier says it: one unit of the stronger
 * currency in the weaker one ("1 USD = 87.5 KGS"), whichever way round the
 * payment went. `rate` is units of `received` per one unit of `own`.
 */
export function rateLabel(rate: number, own: string, received: string) {
  const fmt = (n: number) => String(Number(n.toFixed(n >= 100 ? 2 : 4)));
  return rate >= 1
    ? `1 ${own} = ${fmt(rate)} ${received}`
    : `1 ${received} = ${fmt(1 / rate)} ${own}`;
}
