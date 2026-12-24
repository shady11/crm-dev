-- The starting plans were written in English, but companies read them in a
-- Russian interface. Only the original wording is replaced: a description or
-- a line the operator has since edited stays as it is.
UPDATE "Plan" SET "description" = CASE "description"
  WHEN 'Small developer, one building in sale' THEN 'Небольшой застройщик, один дом в продаже'
  WHEN 'Growing developer with a few buildings in sale' THEN 'Растущий застройщик, несколько домов в продаже'
  WHEN 'Large developer with branches' THEN 'Крупный застройщик с филиалами'
  WHEN 'Holding or group of companies; price by agreement' THEN 'Холдинг или группа компаний, цена по договорённости'
  ELSE "description"
END;

-- Promises of what the CRM doesn't have: API access, 1C, several legal
-- entities, SSO and an IP allowlist. The SLA stays, as a service promise.
UPDATE "Plan" SET "highlights" = array_remove("highlights", 'API access and 1C integration');
UPDATE "Plan" SET "highlights" = array_remove("highlights", 'Several legal entities in one account');
UPDATE "Plan" SET "highlights" = array_replace("highlights", 'SSO, IP allowlist and SLA', 'Гарантированный уровень обслуживания (SLA)');

UPDATE "Plan" SET "highlights" = array_replace("highlights", 'Chessboard, leads, clients, deals and payments', 'Шахматка, лиды, клиенты, сделки и платежи');
UPDATE "Plan" SET "highlights" = array_replace("highlights", 'Standard document templates', 'Стандартные шаблоны документов');
UPDATE "Plan" SET "highlights" = array_replace("highlights", 'Email payment reminders', 'Напоминания об оплате по email');
UPDATE "Plan" SET "highlights" = array_replace("highlights", 'Chat support in business hours', 'Поддержка в чате в рабочее время');
UPDATE "Plan" SET "highlights" = array_replace("highlights", 'Discount approval limits per role', 'Лимиты скидок для каждой роли');
UPDATE "Plan" SET "highlights" = array_replace("highlights", 'Payment reminders: automatic email and one-click WhatsApp', 'Напоминания об оплате: автоматически по email и в один клик в WhatsApp');
UPDATE "Plan" SET "highlights" = array_replace("highlights", 'Chat and phone support', 'Поддержка в чате и по телефону');
UPDATE "Plan" SET "highlights" = array_replace("highlights", 'Priority support with a named manager', 'Приоритетная поддержка с персональным менеджером');
UPDATE "Plan" SET "highlights" = array_replace("highlights", 'Dedicated manager', 'Персональный менеджер');
