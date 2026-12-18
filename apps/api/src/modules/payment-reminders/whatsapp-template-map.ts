import { ReminderContext } from './reminder-context.builder';
import { ReminderLanguage } from './reminder-templates';

/** The values a WhatsApp template body may refer to, as {{client_name}} etc. */
export type WhatsAppParameterName =
  'client_name' | 'company_name' | 'amount' | 'due_date' | 'deal_number';

export interface WhatsAppTemplateSpec {
  /** Must match the template's exact name as created in WhatsApp Manager. */
  name: string;
  /**
   * The body as submitted to Meta, per language, with named parameters.
   * Every language of one template uses the same set of parameters.
   * Meta rejects a body that starts or ends with a parameter, so each one
   * opens with a greeting and ends with a plain sentence.
   */
  bodies: Record<ReminderLanguage, string>;
}

/**
 * Meta's code for each language the CRM writes reminders in: a template is
 * approved per name and language, and the send must name the same language.
 * https://developers.facebook.com/documentation/business-messaging/whatsapp/templates/supported-languages/
 */
export const WHATSAPP_LANGUAGE_CODES: Record<ReminderLanguage, string> = {
  ru: 'ru',
  ky: 'ky_KG',
  en: 'en_US',
};

/**
 * The language a reminder goes out in: the company's own, unless
 * WHATSAPP_TEMPLATE_LANGUAGE pins every company to one of them (for when
 * only that language's templates are approved yet).
 */
export function whatsappLanguage(
  companyLanguage: ReminderLanguage,
): ReminderLanguage {
  const pinned = process.env.WHATSAPP_TEMPLATE_LANGUAGE?.trim();
  if (!pinned) return companyLanguage;
  const match = (
    Object.entries(WHATSAPP_LANGUAGE_CODES) as [ReminderLanguage, string][]
  ).find(
    ([language, code]) =>
      code.toLowerCase() === pinned.toLowerCase() || language === pinned,
  );
  return match ? match[0] : companyLanguage;
}

/**
 * One WhatsApp template per reminder stage (REMINDER_STAGES in
 * payment-reminders.constants.ts). WhatsApp only lets a business start a
 * conversation with a template Meta has approved, so a stage only sends
 * once its template exists, in the right language, in the WhatsApp
 * Business Account. `npm run whatsapp -- templates` submits them all
 * (category Utility); see docs/whatsapp-setup.md.
 */
export const WHATSAPP_TEMPLATE_MAP: Record<string, WhatsAppTemplateSpec> = {
  payment_due_soon: {
    name: 'payment_due_soon',
    bodies: {
      ru: 'Здравствуйте, {{client_name}}! Компания {{company_name}} напоминает: {{due_date}} наступает срок оплаты {{amount}} по договору {{deal_number}}. Если вы уже оплатили, просто не обращайте внимания на это сообщение.',
      ky: 'Саламатсызбы, {{client_name}}! {{company_name}} компаниясы эскертет: {{deal_number}} келишими боюнча {{amount}} төлөөнүн мөөнөтү {{due_date}}. Эгер төлөп койсоңуз, бул билдирүүгө көңүл бурбаңыз.',
      en: 'Hello {{client_name}}! This is a reminder from {{company_name}}: a payment of {{amount}} for contract {{deal_number}} is due on {{due_date}}. If you have already paid, please ignore this message.',
    },
  },
  payment_due_today: {
    name: 'payment_due_today',
    bodies: {
      ru: 'Здравствуйте, {{client_name}}! Компания {{company_name}} напоминает: сегодня срок оплаты {{amount}} по договору {{deal_number}}. Если вы уже оплатили, просто не обращайте внимания на это сообщение.',
      ky: 'Саламатсызбы, {{client_name}}! {{company_name}} компаниясы эскертет: {{deal_number}} келишими боюнча {{amount}} төлөөнүн мөөнөтү бүгүн. Эгер төлөп койсоңуз, бул билдирүүгө көңүл бурбаңыз.',
      en: 'Hello {{client_name}}! This is a reminder from {{company_name}}: your payment of {{amount}} for contract {{deal_number}} is due today. If you have already paid, please ignore this message.',
    },
  },
  payment_overdue_1: {
    name: 'payment_overdue_1',
    bodies: {
      ru: 'Здравствуйте, {{client_name}}! Компания {{company_name}} сообщает: оплата {{amount}} по договору {{deal_number}} со сроком {{due_date}} просрочена. Пожалуйста, свяжитесь с нами, чтобы договориться об оплате.',
      ky: 'Саламатсызбы, {{client_name}}! {{company_name}} компаниясы кабарлайт: {{deal_number}} келишими боюнча {{amount}} төлөм ({{due_date}} мөөнөтү) кечиктирилди. Төлөм боюнча макулдашуу үчүн биз менен байланышыңыз.',
      en: 'Hello {{client_name}}! A message from {{company_name}}: your payment of {{amount}} for contract {{deal_number}} (due {{due_date}}) is now overdue. Please contact us to arrange payment.',
    },
  },
  payment_overdue_7: {
    name: 'payment_overdue_7',
    bodies: {
      ru: 'Здравствуйте, {{client_name}}! Компания {{company_name}} сообщает: оплата {{amount}} по договору {{deal_number}} просрочена на 7 дней. Пожалуйста, свяжитесь с нами как можно скорее.',
      ky: 'Саламатсызбы, {{client_name}}! {{company_name}} компаниясы кабарлайт: {{deal_number}} келишими боюнча {{amount}} төлөм 7 күнгө кечиктирилди. Мүмкүн болушунча тезирээк биз менен байланышыңыз.',
      en: 'Hello {{client_name}}! A message from {{company_name}}: your payment of {{amount}} for contract {{deal_number}} is now 7 days overdue. Please contact us as soon as possible.',
    },
  },
  payment_overdue_30: {
    name: 'payment_overdue_30',
    bodies: {
      ru: 'Здравствуйте, {{client_name}}! Компания {{company_name}} сообщает: оплата {{amount}} по договору {{deal_number}} просрочена на 30 дней. Пожалуйста, срочно свяжитесь с нами.',
      ky: 'Саламатсызбы, {{client_name}}! {{company_name}} компаниясы кабарлайт: {{deal_number}} келишими боюнча {{amount}} төлөм 30 күнгө кечиктирилди. Шашылыш түрдө биз менен байланышыңыз.',
      en: 'Hello {{client_name}}! A message from {{company_name}}: your payment of {{amount}} for contract {{deal_number}} is now 30 days overdue. Please contact us urgently.',
    },
  },
};

/** The parameter names a body uses, in order of first appearance. */
export function templateParameterNames(body: string): WhatsAppParameterName[] {
  const names = [...body.matchAll(/\{\{([a-z_]+)\}\}/g)].map(
    (match) => match[1] as WhatsAppParameterName,
  );
  return [...new Set(names)];
}

/**
 * The client-facing values behind the parameters, in the company's locale
 * and currency ("1 200 000 сом", "12.12.2026"). Meta forbids line breaks,
 * tabs and runs of spaces in a parameter, so whitespace is collapsed.
 */
export function templateParameterValues(
  context: ReminderContext,
): Record<WhatsAppParameterName, string> {
  const clean = (value: string) => value.replace(/\s+/g, ' ').trim();
  return {
    client_name: clean(context.client.fullName),
    company_name: clean(context.company.name),
    amount: clean(context.schedule.amountText),
    due_date: clean(context.schedule.dueDateText),
    deal_number: clean(context.deal.dealNumber),
  };
}

/** The body with its parameters filled in: what the client actually reads. */
export function renderWhatsAppTemplate(
  templateKey: string,
  language: ReminderLanguage,
  context: ReminderContext,
): string {
  const template = requireTemplate(templateKey);
  const values = templateParameterValues(context);
  return template.bodies[language].replace(
    /\{\{([a-z_]+)\}\}/g,
    (_, name: WhatsAppParameterName) => values[name],
  );
}

function requireTemplate(templateKey: string): WhatsAppTemplateSpec {
  const template = WHATSAPP_TEMPLATE_MAP[templateKey];
  if (!template) {
    throw new Error(
      `No WhatsApp template mapped for reminder "${templateKey}". ` +
        'Add an entry to WHATSAPP_TEMPLATE_MAP and create the template in WhatsApp Manager.',
    );
  }
  return template;
}

/**
 * The exact request body Meta's Cloud API expects to send a reminder
 * template — kept free of Nest and Prisma so the payload can be unit-tested
 * and reused by the whatsapp CLI without a network call.
 */
export function buildWhatsAppTemplateRequest(
  to: string,
  templateKey: string,
  context: ReminderContext,
  language: ReminderLanguage,
) {
  const template = requireTemplate(templateKey);
  const values = templateParameterValues(context);

  return {
    messaging_product: 'whatsapp' as const,
    // Meta expects digits only (country code + number), no leading "+".
    to: to.replace(/[^\d]/g, ''),
    type: 'template' as const,
    template: {
      name: template.name,
      language: { code: WHATSAPP_LANGUAGE_CODES[language] },
      components: [
        {
          type: 'body',
          parameters: templateParameterNames(template.bodies[language]).map(
            (name) => ({
              type: 'text',
              parameter_name: name,
              text: values[name],
            }),
          ),
        },
      ],
    },
  };
}

/** Sample values Meta's reviewers see when a template is submitted. */
export const TEMPLATE_EXAMPLE_VALUES: Record<
  ReminderLanguage,
  Record<WhatsAppParameterName, string>
> = {
  ru: {
    client_name: 'Айгуль Асанова',
    company_name: 'Кереге Строй',
    amount: '150 000 сом',
    due_date: '25.12.2026',
    deal_number: 'Д-2026-0042',
  },
  ky: {
    client_name: 'Айгүл Асанова',
    company_name: 'Кереге Курулуш',
    amount: '150 000 сом',
    due_date: '25.12.2026',
    deal_number: 'Д-2026-0042',
  },
  en: {
    client_name: 'Aigul Asanova',
    company_name: 'Kerege Build',
    amount: 'KGS 150,000',
    due_date: '12/25/2026',
    deal_number: 'D-2026-0042',
  },
};

/** The body to POST to /{waba-id}/message_templates to submit a template. */
export function buildTemplateCreationRequest(
  templateKey: string,
  language: ReminderLanguage,
) {
  const template = requireTemplate(templateKey);
  const body = template.bodies[language];
  const examples = TEMPLATE_EXAMPLE_VALUES[language];

  return {
    name: template.name,
    language: WHATSAPP_LANGUAGE_CODES[language],
    category: 'UTILITY',
    parameter_format: 'NAMED',
    components: [
      {
        type: 'BODY',
        text: body,
        example: {
          body_text_named_params: templateParameterNames(body).map((name) => ({
            param_name: name,
            example: examples[name],
          })),
        },
      },
    ],
  };
}
