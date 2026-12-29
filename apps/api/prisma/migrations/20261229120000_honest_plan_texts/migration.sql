-- A plan sold by agreement shows companies no price.
ALTER TABLE "Plan" ADD COLUMN "priceByAgreement" BOOLEAN NOT NULL DEFAULT false;

-- Enterprise said "price by agreement" and showed 1,500 USD next to it.
UPDATE "Plan" SET "priceByAgreement" = true
WHERE "description" = 'Холдинг или группа компаний, цена по договорённости';
UPDATE "Plan" SET "description" = 'Холдинг или группа компаний'
WHERE "description" = 'Холдинг или группа компаний, цена по договорённости';

-- The plan texts below are replaced only where they still have the original
-- wording: a line or a plan the operator has since edited stays as it is.

-- Every plan has one-click WhatsApp reminders and discount limits per role,
-- but only Business listed them.
UPDATE "Plan" SET "highlights" = array_replace(
  "highlights",
  'Напоминания об оплате по email',
  'Напоминания об оплате: автоматически по email и в один клик в WhatsApp'
) || CASE
  WHEN 'Лимиты скидок для каждой роли' = ANY("highlights") THEN ARRAY[]::TEXT[]
  ELSE ARRAY['Лимиты скидок для каждой роли']
END
WHERE "name" = 'Start' AND 'Напоминания об оплате по email' = ANY("highlights");

UPDATE "Plan" SET "highlights" = ARRAY['Всё, что есть в тарифе Start'] || array_remove(
  array_remove("highlights", 'Лимиты скидок для каждой роли'),
  'Напоминания об оплате: автоматически по email и в один клик в WhatsApp'
)
WHERE "name" = 'Business'
  AND 'Лимиты скидок для каждой роли' = ANY("highlights")
  AND 'Напоминания об оплате: автоматически по email и в один клик в WhatsApp' = ANY("highlights")
  AND EXISTS (SELECT 1 FROM "Plan" WHERE "name" = 'Start');

-- Pro and Enterprise have the features of Business; what differs is how
-- many projects and users, and the service.
UPDATE "Plan" SET "highlights" = ARRAY['Те же функции, что в Business, для большего числа проектов и пользователей'] || "highlights"
WHERE "name" = 'Pro'
  AND 'Приоритетная поддержка с персональным менеджером' = ANY("highlights")
  AND EXISTS (SELECT 1 FROM "Plan" b WHERE b."name" = 'Business' AND b."features" @> "Plan"."features" AND "Plan"."features" @> b."features");

UPDATE "Plan" SET "highlights" = ARRAY['Те же функции, что в Business, без ограничений по проектам и пользователям'] || "highlights"
WHERE "name" = 'Enterprise'
  AND 'Персональный менеджер' = ANY("highlights")
  AND "maxProjects" IS NULL AND "maxUsers" IS NULL
  AND EXISTS (SELECT 1 FROM "Plan" b WHERE b."name" = 'Business' AND b."features" @> "Plan"."features" AND "Plan"."features" @> b."features");
