-- Importing units is part of every plan, no longer a feature a plan switches on.
UPDATE "Plan" SET "features" = array_remove("features", 'bulk_import');
