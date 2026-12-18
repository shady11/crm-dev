# WhatsApp payment reminders — setup

Payment reminders (T-3 days, due today, 1/7/30 days overdue) go to a
client's WhatsApp automatically once the API has WhatsApp Cloud API
credentials. Without them, or when a send fails, the reminder waits for
the deal's manager as a task, as before.

A reminder goes by WhatsApp only to a client whose card has the
**WhatsApp** field filled in.

## 1. Meta side (once)

1. A Meta app with the WhatsApp use case, linked to the business portfolio
   (developers.facebook.com → the app → WhatsApp → API Setup).
2. From API Setup note the **Phone number ID** and the **WhatsApp Business
   Account ID** (WABA ID).
3. While testing with Meta's free test number, add each recipient under
   "To" on API Setup and confirm the code sent to them. A test number only
   delivers to those (at most 5) numbers; anything else fails with
   `#131030` and goes to the manager instead.

## 2. Permanent access token

The token on API Setup expires after 24 hours. For the CRM use a system
user token that does not expire:

1. business.facebook.com → **Settings** → **Users** → **System users** →
   **Add**. Any name, role **Admin**.
2. On that system user: **Assign assets** → **Apps** → your app → full
   control; then **WhatsApp accounts** → your WABA → full control.
3. **Generate token** → choose the app → expiration **Never** → permissions
   `whatsapp_business_messaging` and `whatsapp_business_management`.
4. Copy the token once (Meta does not show it again) into the API settings
   below. Treat it like a password.

## 3. API settings

Development (`apps/api/.env`) or production (`.env.prod`):

```bash
WHATSAPP_ACCESS_TOKEN=...            # the system user token
WHATSAPP_PHONE_NUMBER_ID=...         # API Setup → Phone number ID
WHATSAPP_BUSINESS_ACCOUNT_ID=...     # API Setup → WhatsApp Business Account ID
# WHATSAPP_TEMPLATE_LANGUAGE=ru      # optional, see below
```

Restart the API afterwards (`docker compose restart api`, or `up -d` for
production).

Check the connection with Meta's built-in template:

```bash
docker compose exec api npm run whatsapp -- test +996700000000
# production image:
docker compose -f docker-compose.prod.yml --env-file .env.prod exec api node dist/src/cli/whatsapp.js test +996700000000
```

## 4. Reminder templates

WhatsApp only lets a business start a conversation with a template Meta has
approved. The five reminder templates, in Russian, Kyrgyz and English, live
in `apps/api/src/modules/payment-reminders/whatsapp-template-map.ts`. Submit
them with one command instead of typing them into WhatsApp Manager:

```bash
docker compose exec api npm run whatsapp -- templates          # Russian
docker compose exec api npm run whatsapp -- templates ru ky en # all three
docker compose exec api npm run whatsapp -- status             # review status
```

They are submitted as category **Utility** with named parameters
(`{{client_name}}`, `{{company_name}}`, `{{amount}}`, `{{due_date}}`,
`{{deal_number}}`). Review usually takes minutes. Once a template is
`APPROVED`, send yourself a real one:

```bash
docker compose exec api npm run whatsapp -- test +996700000000 payment_due_soon ru
```

Each company's reminders go out in its own language (company settings →
locale): `ru`, `ky_KG` or `en_US`. If only some languages are approved, set
`WHATSAPP_TEMPLATE_LANGUAGE=ru` to send every company's reminders in
Russian until the rest are.

Changing a template's wording: edit `whatsapp-template-map.ts`, then edit the
template in WhatsApp Manager to match (or delete it there and submit again).
The text the client actually received is saved on the reminder record.

## 5. Before real clients

- **Own phone number.** The test number cannot reach clients. Add the
  company's number in WhatsApp Manager (it must not be in use in the
  WhatsApp app), verify it by SMS or call, and put its Phone number ID in
  `WHATSAPP_PHONE_NUMBER_ID`.
- **Business verification** of the portfolio raises the low starting limit
  on how many clients the number may message per day, and is needed for
  the display name to be shown.
- **Payment method** on the WhatsApp account: utility templates are paid
  per delivered message.
- **App mode.** Switch the Meta app from Development to Live.

## Common errors

The error is saved on the reminder (`failureReason`) and the API log.

| Code | Meaning | Fix |
| --- | --- | --- |
| `#190` | Token expired or revoked | Generate a system user token (section 2) |
| `#131030` | Recipient not allowed for a test number | Add the number under "To" on API Setup |
| `#132001` | Template missing in that language | `npm run whatsapp -- templates <lang>` and wait for approval |
| `#131031` | WhatsApp account locked | Check Business Support Home in Meta Business Suite |
| `#131026` | Number not on WhatsApp | Correct the client's WhatsApp number |
