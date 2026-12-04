-- New companies start on a trial of the plan that has trialDays set.
ALTER TABLE "Plan" ADD COLUMN "trialDays" INTEGER;

-- Business, 14 days, as the default trial.
UPDATE "Plan" SET "trialDays" = 14 WHERE "name" = 'Business';
