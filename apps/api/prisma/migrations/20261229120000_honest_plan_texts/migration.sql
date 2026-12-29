-- A plan sold by agreement shows companies no price.
ALTER TABLE "Plan" ADD COLUMN "priceByAgreement" BOOLEAN NOT NULL DEFAULT false;

-- Enterprise said "price by agreement" and showed 1,500 USD next to it.
UPDATE "Plan" SET "priceByAgreement" = true
WHERE "description" = 'Холдинг или группа компаний, цена по договорённости';

-- The texts below are replaced only where they still have the original
-- wording: whatever the operator has since edited stays as it is.
UPDATE "Plan" SET "description" = CASE "description"
  WHEN 'Небольшой застройщик, один дом в продаже' THEN 'Один дом в продаже'
  WHEN 'Растущий застройщик, несколько домов в продаже' THEN 'Несколько домов в продаже'
  WHEN 'Крупный застройщик с филиалами' THEN 'Крупный застройщик'
  WHEN 'Холдинг или группа компаний, цена по договорённости' THEN 'Группа компаний'
  ELSE "description"
END;

-- Every plan has payment reminders and discount limits per role, but only
-- Business listed the limits.
UPDATE "Plan" SET "highlights" = "highlights" || ARRAY['Лимиты скидок по ролям']
WHERE "name" = 'Start'
  AND 'Напоминания об оплате по email' = ANY("highlights")
  AND NOT 'Лимиты скидок для каждой роли' = ANY("highlights");

UPDATE "Plan" SET "highlights" = ARRAY['Всё из Start'] || array_replace(
  array_remove(
    array_remove("highlights", 'Лимиты скидок для каждой роли'),
    'Напоминания об оплате: автоматически по email и в один клик в WhatsApp'
  ),
  'Поддержка в чате и по телефону', 'Поддержка по телефону'
)
WHERE "name" = 'Business'
  AND 'Лимиты скидок для каждой роли' = ANY("highlights")
  AND 'Напоминания об оплате: автоматически по email и в один клик в WhatsApp' = ANY("highlights")
  AND EXISTS (SELECT 1 FROM "Plan" WHERE "name" = 'Start');

-- Pro and Enterprise have the features of Business; what differs is how
-- many projects and users, and the service.
UPDATE "Plan" SET "highlights" = ARRAY['Всё из Business'] || "highlights"
WHERE (
    ("name" = 'Pro' AND 'Приоритетная поддержка с персональным менеджером' = ANY("highlights"))
    OR ("name" = 'Enterprise' AND 'Персональный менеджер' = ANY("highlights"))
  )
  AND EXISTS (SELECT 1 FROM "Plan" b WHERE b."name" = 'Business' AND "Plan"."features" @> b."features");

-- Shorter wording, a line each on the plan's card.
UPDATE "Plan" SET "highlights" = array_replace("highlights", 'Шахматка, лиды, клиенты, сделки и платежи', 'Шахматка, сделки, платежи');
UPDATE "Plan" SET "highlights" = array_replace("highlights", 'Стандартные шаблоны документов', 'Готовые шаблоны');
UPDATE "Plan" SET "highlights" = array_replace("highlights", 'Напоминания об оплате по email', 'Напоминания об оплате');
UPDATE "Plan" SET "highlights" = array_replace("highlights", 'Поддержка в чате в рабочее время', 'Поддержка в чате');
UPDATE "Plan" SET "highlights" = array_replace("highlights", 'Гарантированный уровень обслуживания (SLA)', 'Гарантия SLA');
UPDATE "Plan" SET "highlights" = array_remove("highlights", 'Приоритетная поддержка с персональным менеджером')
  || ARRAY['Приоритетная поддержка', 'Персональный менеджер']
WHERE 'Приоритетная поддержка с персональным менеджером' = ANY("highlights");
