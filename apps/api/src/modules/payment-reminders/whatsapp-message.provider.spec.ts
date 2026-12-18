import { buildReminderContext } from './reminder-context.builder';
import {
  buildTemplateCreationRequest,
  buildWhatsAppTemplateRequest,
  renderWhatsAppTemplate,
  templateParameterNames,
  WHATSAPP_LANGUAGE_CODES,
  WHATSAPP_TEMPLATE_MAP,
  whatsappLanguage,
} from './whatsapp-template-map';
import { REMINDER_STAGES } from './payment-reminders.constants';
import { ReminderLanguage } from './reminder-templates';

const context = buildReminderContext({
  clientFullName: 'Айгуль  Асанова',
  dealNumber: '2026-0001',
  scheduleAmount: 150000,
  scheduleDueDate: new Date('2026-02-01'),
  companyName: 'Acme Homes',
  locale: 'ru-RU',
  currency: 'KGS',
});

const languages = Object.keys(WHATSAPP_LANGUAGE_CODES) as ReminderLanguage[];

describe('buildWhatsAppTemplateRequest', () => {
  it('strips non-digit characters from the recipient number', () => {
    const request = buildWhatsAppTemplateRequest(
      '+996 (700) 00-00-00',
      'payment_due_soon',
      context,
      'ru',
    );

    expect(request.to).toBe('996700000000');
  });

  it('sends the company-language template with named, client-facing parameters', () => {
    const request = buildWhatsAppTemplateRequest(
      '996700000000',
      'payment_due_soon',
      context,
      'ru',
    );

    expect(request.template.name).toBe('payment_due_soon');
    expect(request.template.language.code).toBe('ru');
    expect(request.template.components[0].parameters).toEqual([
      { type: 'text', parameter_name: 'client_name', text: 'Айгуль Асанова' },
      { type: 'text', parameter_name: 'company_name', text: 'Acme Homes' },
      { type: 'text', parameter_name: 'due_date', text: '01.02.2026' },
      { type: 'text', parameter_name: 'amount', text: '150 000 сом' },
      { type: 'text', parameter_name: 'deal_number', text: '2026-0001' },
    ]);
  });

  it('uses Meta’s code for Kyrgyz', () => {
    const request = buildWhatsAppTemplateRequest(
      '996700000000',
      'payment_due_today',
      context,
      'ky',
    );
    expect(request.template.language.code).toBe('ky_KG');
  });

  it('throws for a reminder stage with no WhatsApp template', () => {
    expect(() =>
      buildWhatsAppTemplateRequest(
        '996700000000',
        'not_a_real_stage',
        context,
        'ru',
      ),
    ).toThrow(/No WhatsApp template mapped/);
  });
});

describe('WHATSAPP_TEMPLATE_MAP', () => {
  it('has a template for every reminder stage', () => {
    for (const stage of REMINDER_STAGES) {
      expect(WHATSAPP_TEMPLATE_MAP[stage.templateKey]).toBeDefined();
    }
  });

  it.each(Object.keys(WHATSAPP_TEMPLATE_MAP))(
    '%s: same parameters in every language, none at the start or end',
    (key) => {
      const bodies = WHATSAPP_TEMPLATE_MAP[key].bodies;
      const expected = [...templateParameterNames(bodies.ru)].sort();
      for (const language of languages) {
        const body = bodies[language];
        expect([...templateParameterNames(body)].sort()).toEqual(expected);
        expect(body.startsWith('{{')).toBe(false);
        expect(body.trimEnd().endsWith('}}')).toBe(false);
        expect(body.length).toBeLessThanOrEqual(1024);
      }
    },
  );
});

describe('renderWhatsAppTemplate', () => {
  it('fills the approved body with the reminder values', () => {
    expect(renderWhatsAppTemplate('payment_overdue_7', 'ru', context)).toBe(
      'Здравствуйте, Айгуль Асанова! Компания Acme Homes сообщает: оплата 150 000 сом по договору 2026-0001 просрочена на 7 дней. Пожалуйста, свяжитесь с нами как можно скорее.',
    );
  });
});

describe('buildTemplateCreationRequest', () => {
  it('submits a Utility template with named examples for each parameter', () => {
    const request = buildTemplateCreationRequest('payment_due_today', 'ru');
    expect(request).toMatchObject({
      name: 'payment_due_today',
      language: 'ru',
      category: 'UTILITY',
      parameter_format: 'NAMED',
    });
    expect(
      request.components[0].example.body_text_named_params.map(
        (p) => p.param_name,
      ),
    ).toEqual(['client_name', 'company_name', 'amount', 'deal_number']);
  });
});

describe('whatsappLanguage', () => {
  const original = process.env.WHATSAPP_TEMPLATE_LANGUAGE;
  afterEach(() => {
    if (original === undefined) delete process.env.WHATSAPP_TEMPLATE_LANGUAGE;
    else process.env.WHATSAPP_TEMPLATE_LANGUAGE = original;
  });

  it('follows the company language by default', () => {
    delete process.env.WHATSAPP_TEMPLATE_LANGUAGE;
    expect(whatsappLanguage('ky')).toBe('ky');
  });

  it('can be pinned to one language for every company', () => {
    process.env.WHATSAPP_TEMPLATE_LANGUAGE = 'ru';
    expect(whatsappLanguage('ky')).toBe('ru');
    process.env.WHATSAPP_TEMPLATE_LANGUAGE = 'en_US';
    expect(whatsappLanguage('ru')).toBe('en');
  });
});
