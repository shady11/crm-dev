/**
 * WhatsApp setup helper for payment reminders. Reads the WHATSAPP_* settings
 * from the environment (or apps/api/.env) and talks to Meta's Cloud API.
 *
 *   npm run whatsapp -- status                    # templates and their review status
 *   npm run whatsapp -- templates [ru ky en]      # submit reminder templates (default: ru)
 *   npm run whatsapp -- test +996700000000        # send Meta's hello_world
 *   npm run whatsapp -- test +996700000000 payment_due_soon [ru]
 *
 * In the production image: node dist/src/cli/whatsapp.js <command> ...
 * See docs/whatsapp-setup.md.
 */
import 'dotenv/config';

import { buildReminderContext } from '../modules/payment-reminders/reminder-context.builder';
import { ReminderLanguage } from '../modules/payment-reminders/reminder-templates';
import {
  buildTemplateCreationRequest,
  buildWhatsAppTemplateRequest,
  renderWhatsAppTemplate,
  WHATSAPP_LANGUAGE_CODES,
  WHATSAPP_TEMPLATE_MAP,
} from '../modules/payment-reminders/whatsapp-template-map';

const LANGUAGES = Object.keys(WHATSAPP_LANGUAGE_CODES) as ReminderLanguage[];

interface GraphError {
  message?: string;
  code?: number;
  error_subcode?: number;
  error_user_msg?: string;
}

function env(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(`${name} is not set (apps/api/.env or the environment).`);
  }
  return value;
}

async function graph(
  method: 'GET' | 'POST',
  path: string,
  body?: unknown,
): Promise<Record<string, unknown>> {
  const version = process.env.WHATSAPP_API_VERSION?.trim() || 'v26.0';
  const response = await fetch(
    `https://graph.facebook.com/${version}/${path}`,
    {
      method,
      headers: {
        Authorization: `Bearer ${env('WHATSAPP_ACCESS_TOKEN')}`,
        'Content-Type': 'application/json',
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    },
  );
  const json = (await response.json()) as Record<string, unknown>;
  if (!response.ok) {
    const error = (json.error ?? {}) as GraphError;
    const details = [
      error.code !== undefined ? `#${error.code}` : '',
      error.error_subcode !== undefined ? `/${error.error_subcode}` : '',
      ' ',
      error.error_user_msg ?? error.message ?? `HTTP ${response.status}`,
    ].join('');
    throw new Error(details.trim());
  }
  return json;
}

function parseLanguage(value: string | undefined): ReminderLanguage {
  const language = (value ?? 'ru') as ReminderLanguage;
  if (!LANGUAGES.includes(language)) {
    throw new Error(
      `Unknown language "${value}". Use one of: ${LANGUAGES.join(', ')}.`,
    );
  }
  return language;
}

async function status() {
  const json = await graph(
    'GET',
    `${env('WHATSAPP_BUSINESS_ACCOUNT_ID')}/message_templates?fields=name,language,status,category,rejected_reason&limit=200`,
  );
  const rows = (json.data ?? []) as {
    name: string;
    language: string;
    status: string;
    category: string;
    rejected_reason?: string;
  }[];
  const ours = new Set(Object.values(WHATSAPP_TEMPLATE_MAP).map((t) => t.name));
  for (const row of rows.sort((a, b) => a.name.localeCompare(b.name))) {
    const reason =
      row.rejected_reason && row.rejected_reason !== 'NONE'
        ? ` (${row.rejected_reason})`
        : '';
    console.log(
      `${ours.has(row.name) ? '*' : ' '} ${row.name.padEnd(22)} ${row.language.padEnd(6)} ${row.category.padEnd(14)} ${row.status}${reason}`,
    );
  }
  console.log('\n* = used by payment reminders');
}

async function submitTemplates(languages: ReminderLanguage[]) {
  const wabaId = env('WHATSAPP_BUSINESS_ACCOUNT_ID');
  for (const language of languages) {
    for (const templateKey of Object.keys(WHATSAPP_TEMPLATE_MAP)) {
      const label = `${templateKey} [${WHATSAPP_LANGUAGE_CODES[language]}]`;
      try {
        const json = await graph(
          'POST',
          `${wabaId}/message_templates`,
          buildTemplateCreationRequest(templateKey, language),
        );
        const state =
          typeof json.status === 'string' ? json.status : 'submitted';
        console.log(`✓ ${label}: ${state}`);
      } catch (error) {
        console.log(`✗ ${label}: ${(error as Error).message}`);
      }
    }
  }
  console.log(
    '\nReview usually takes minutes. Check with: npm run whatsapp -- status',
  );
}

async function test(
  to: string | undefined,
  templateKey?: string,
  lang?: string,
) {
  if (!to) throw new Error('Usage: test <phone> [templateKey] [ru|ky|en]');
  const phoneNumberId = env('WHATSAPP_PHONE_NUMBER_ID');

  let body: unknown;
  if (!templateKey || templateKey === 'hello_world') {
    body = {
      messaging_product: 'whatsapp',
      to: to.replace(/[^\d]/g, ''),
      type: 'template',
      template: { name: 'hello_world', language: { code: 'en_US' } },
    };
  } else {
    const language = parseLanguage(lang);
    const context = buildReminderContext({
      clientFullName: 'Тест Клиент',
      dealNumber: 'TEST-0001',
      scheduleAmount: 150000,
      scheduleDueDate: new Date(),
      companyName: 'CRM',
      locale: language === 'en' ? 'en-US' : `${language}-KG`,
      currency: 'KGS',
    });
    body = buildWhatsAppTemplateRequest(to, templateKey, context, language);
    console.log(
      `Text: ${renderWhatsAppTemplate(templateKey, language, context)}`,
    );
  }

  const json = await graph('POST', `${phoneNumberId}/messages`, body);
  const messages = (json.messages ?? []) as { id: string }[];
  console.log(`✓ Accepted by WhatsApp, message id ${messages[0]?.id ?? '?'}`);
}

async function main() {
  const [command, ...args] = process.argv.slice(2);
  switch (command) {
    case 'status':
      return status();
    case 'templates':
      return submitTemplates(
        args.length > 0 ? args.map((a) => parseLanguage(a)) : ['ru'],
      );
    case 'test':
      return test(args[0], args[1], args[2]);
    default:
      console.log(
        'Usage: npm run whatsapp -- status | templates [ru ky en] | test <phone> [templateKey] [ru|ky|en]',
      );
      process.exitCode = command ? 1 : 0;
  }
}

main().catch((error: unknown) => {
  const message =
    error instanceof Error ? error.message : JSON.stringify(error);
  console.error(`✗ ${message}`);
  process.exitCode = 1;
});
