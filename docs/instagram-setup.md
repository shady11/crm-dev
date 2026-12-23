# Instagram Direct: setup

The CRM reads the Direct messages of a connected Instagram account once a minute and lists every conversation under Leads, **Instagram Direct**. A person decides which ones become leads. "Create lead" opens the lead form, already filled in by an AI agent (Claude) from the chat, to be checked and saved. Everything goes through Meta's own Instagram API. No ManyChat or other middleman is involved, and the server needs no public address, domain or certificate: the CRM calls Instagram, never the other way round.

## 1. The agent's key (once per server)

1. Create an API key at <https://platform.claude.com/settings/keys> and add credit to the account.
2. Put it in the server's environment as `ANTHROPIC_API_KEY` and restart the API.

`INSTAGRAM_LEAD_MODEL` chooses the model. The default is `claude-haiku-5-5`, the cheapest. If it fills in forms wrongly too often, set `claude-opus-5-6`: it is more capable and costs about 40 times more per token.

Without a key, or if the agent can't read a chat, the form still opens and is filled in by hand.

A conversation is sent to Anthropic only when someone presses "Create lead" on it. Say so in your privacy policy if you have one.

## 2. The Instagram account

1. In the Instagram app, switch the account to a professional one (Business or Creator).
2. In the message settings, allow connected tools to access messages.

## 3. The Meta app and the token

1. Open the app at <https://developers.facebook.com/apps> and add the **Instagram** product.
2. Under App roles, add the account as an **Instagram Tester**, then accept the invitation in Instagram (Settings, Website permissions, Apps and websites, Tester invites).
3. In Instagram, "API setup with Instagram login", add the account and press **Generate token**. The token needs `instagram_business_basic` and `instagram_business_manage_messages`.

Meta moves and renames these pages now and then; look for the same words nearby.

## 4. Connect it in the CRM

Company settings, **Integrations**, **Instagram**: paste the token. The branch decides whose inbox the messages are in (company-wide roles see every one); the manager is suggested in the form of a new lead. The CRM encrypts the token and renews it before its 60 days run out.

The encryption key is derived from `JWT_SECRET`. After changing that secret, connect the account again.

The first sync also loads conversations from the last 30 days, up to 20 latest messages each. Instagram limits how fast they can be read, so allow about 10 seconds per conversation.

The inbox is open to roles that can assign leads, because private chats land there too. They get one notification when something new arrives. The manager of a lead sees that lead's chat, and is notified of new messages in it.

## What needs Meta's approval

A new Meta app has Standard Access, meant for the developer's own accounts. Until the app has Advanced Access, Meta may hide messages from people who have no role in it. **Make the first test from an Instagram account that is also added as a tester**, then from an ordinary one.

If ordinary people's messages don't come through, or the CRM is to serve accounts of other companies, request Advanced Access for the two permissions above. That takes App Review and Business Verification, which in turn needs a website on your own domain.

## Limits

- The CRM only reads Direct. Answer clients in Instagram; the answer appears in the CRM within a minute or two, marks the lead as contacted and closes its "Reply on Instagram" task.
- Photos and voice messages are shown as "Attachment without text". The agent doesn't look inside them.
- A lead from Instagram has no phone number until the client writes one. Add it with Edit. A lead can't be turned into a new client without it.

## If messages don't arrive

The account's card in settings shows when messages were last checked and the error Instagram returned, if any. "Session has expired" or "Invalid OAuth access token" means a new token is needed: generate one and paste it in the same form.
