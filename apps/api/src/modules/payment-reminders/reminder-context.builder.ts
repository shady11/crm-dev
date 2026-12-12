import { Prisma } from '@/generated/prisma/client';

export interface ReminderContext {
  client: { fullName: string };
  deal: { dealNumber: string };
  schedule: {
    /** Plain, for WhatsApp template parameters: "1,200,000.00", "2026-12-12". */
    amount: string;
    dueDate: string;
    /** In the company's locale, with its currency: "1 200 000 сом", "12.12.2026". */
    amountText: string;
    dueDateText: string;
  };
  company: { name: string };
}

function money(value: Prisma.Decimal | number): string {
  return new Intl.NumberFormat('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number(value));
}

function localMoney(
  value: Prisma.Decimal | number,
  locale: string,
  currency: string,
): string {
  // Whole amounts without ",00"; anything else with both tiyin digits.
  const digits = Number.isInteger(Number(value)) ? 0 : 2;
  // ICU writes the som as "KGS" in Russian; people there write "сом".
  if (currency === 'KGS' && /^(ru|ky)/i.test(locale)) {
    return `${new Intl.NumberFormat('ru-RU', { minimumFractionDigits: digits, maximumFractionDigits: 2 }).format(Number(value))} сом`;
  }
  try {
    return new Intl.NumberFormat(locale, {
      style: 'currency',
      currency,
      minimumFractionDigits: digits,
      maximumFractionDigits: 2,
    }).format(Number(value));
  } catch {
    // An unknown currency or locale code: the number, then the code.
    return `${new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 }).format(Number(value))} ${currency}`;
  }
}

function date(value: Date): string {
  return value.toISOString().slice(0, 10);
}

function localDate(value: Date, locale: string): string {
  // ICU's Kyrgyz date is ISO-like; dd.mm.yyyy is what's written there.
  if (/^ky/i.test(locale)) locale = 'ru-RU';
  try {
    // Due dates are calendar days stored at UTC midnight.
    return new Intl.DateTimeFormat(locale, {
      timeZone: 'UTC',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    }).format(value);
  } catch {
    return date(value);
  }
}

export function buildReminderContext(params: {
  clientFullName: string;
  dealNumber: string;
  scheduleAmount: Prisma.Decimal | number;
  scheduleDueDate: Date;
  companyName: string;
  /** The company's, e.g. "ru-RU"; defaults to the pilot market. */
  locale?: string | null;
  currency?: string | null;
}): ReminderContext {
  const locale = params.locale || 'ru-RU';
  const currency = params.currency || 'KGS';

  return {
    client: { fullName: params.clientFullName },
    deal: { dealNumber: params.dealNumber },
    schedule: {
      amount: money(params.scheduleAmount),
      dueDate: date(params.scheduleDueDate),
      amountText: localMoney(params.scheduleAmount, locale, currency),
      dueDateText: localDate(params.scheduleDueDate, locale),
    },
    company: { name: params.companyName },
  };
}
