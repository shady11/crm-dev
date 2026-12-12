/**
 * Short, WhatsApp-length text — not the HTML+PDF templates used by
 * document-generation. Keyed by language, then templateKey, referenced from
 * both REMINDER_STAGES (payment-reminders.constants.ts) and the
 * OutboundMessage row each render produces, so a sent message is always
 * traceable to exactly which wording fired it.
 *
 * Written in the company's language (Company.locale): with no WhatsApp
 * gateway yet, the manager sends this text from their own WhatsApp, so it
 * has to read as theirs.
 */
export type ReminderLanguage = 'ru' | 'ky' | 'en';

export const REMINDER_TEMPLATES: Record<
  ReminderLanguage,
  Record<string, string>
> = {
  ru: {
    payment_due_soon:
      'Здравствуйте, {{client.fullName}}! Напоминаем: {{schedule.dueDateText}} наступает срок оплаты {{schedule.amountText}} по договору {{deal.dealNumber}}. — {{company.name}}',
    payment_due_today:
      'Здравствуйте, {{client.fullName}}! Сегодня срок оплаты {{schedule.amountText}} по договору {{deal.dealNumber}}. — {{company.name}}',
    payment_overdue_1:
      'Здравствуйте, {{client.fullName}}! Оплата {{schedule.amountText}} по договору {{deal.dealNumber}} (срок {{schedule.dueDateText}}) просрочена. Пожалуйста, свяжитесь с нами, чтобы договориться об оплате. — {{company.name}}',
    payment_overdue_7:
      'Здравствуйте, {{client.fullName}}! Оплата {{schedule.amountText}} по договору {{deal.dealNumber}} просрочена на 7 дней. Пожалуйста, свяжитесь с нами как можно скорее. — {{company.name}}',
    payment_overdue_30:
      'Здравствуйте, {{client.fullName}}! Оплата {{schedule.amountText}} по договору {{deal.dealNumber}} просрочена на 30 дней. Пожалуйста, срочно свяжитесь с нами. — {{company.name}}',
  },
  ky: {
    payment_due_soon:
      'Саламатсызбы, {{client.fullName}}! Эскертебиз: {{deal.dealNumber}} келишими боюнча {{schedule.amountText}} төлөөнүн мөөнөтү — {{schedule.dueDateText}}. — {{company.name}}',
    payment_due_today:
      'Саламатсызбы, {{client.fullName}}! {{deal.dealNumber}} келишими боюнча {{schedule.amountText}} төлөөнүн мөөнөтү бүгүн. — {{company.name}}',
    payment_overdue_1:
      'Саламатсызбы, {{client.fullName}}! {{deal.dealNumber}} келишими боюнча {{schedule.amountText}} төлөм ({{schedule.dueDateText}} мөөнөтү) кечиктирилди. Төлөм боюнча макулдашуу үчүн биз менен байланышыңыз. — {{company.name}}',
    payment_overdue_7:
      'Саламатсызбы, {{client.fullName}}! {{deal.dealNumber}} келишими боюнча {{schedule.amountText}} төлөм 7 күнгө кечиктирилди. Мүмкүн болушунча тезирээк биз менен байланышыңыз. — {{company.name}}',
    payment_overdue_30:
      'Саламатсызбы, {{client.fullName}}! {{deal.dealNumber}} келишими боюнча {{schedule.amountText}} төлөм 30 күнгө кечиктирилди. Шашылыш түрдө биз менен байланышыңыз. — {{company.name}}',
  },
  en: {
    payment_due_soon:
      'Hi {{client.fullName}}, a payment of {{schedule.amountText}} for deal {{deal.dealNumber}} is due on {{schedule.dueDateText}}. — {{company.name}}',
    payment_due_today:
      'Hi {{client.fullName}}, your payment of {{schedule.amountText}} for deal {{deal.dealNumber}} is due today. — {{company.name}}',
    payment_overdue_1:
      'Hi {{client.fullName}}, your payment of {{schedule.amountText}} for deal {{deal.dealNumber}} (due {{schedule.dueDateText}}) is now overdue. Please contact us to arrange payment. — {{company.name}}',
    payment_overdue_7:
      'Hi {{client.fullName}}, your payment of {{schedule.amountText}} for deal {{deal.dealNumber}} is now 7 days overdue. Please contact us as soon as possible. — {{company.name}}',
    payment_overdue_30:
      'Hi {{client.fullName}}, your payment of {{schedule.amountText}} for deal {{deal.dealNumber}} is now 30 days overdue. Please contact us urgently to resolve this. — {{company.name}}',
  },
};

/** "ru-RU" → "ru"; anything unknown → Russian, the pilot market's language. */
export function reminderLanguage(
  locale: string | null | undefined,
): ReminderLanguage {
  const language = (locale ?? '').slice(0, 2).toLowerCase();
  return language === 'ky' || language === 'en' ? language : 'ru';
}
