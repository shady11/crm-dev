/**
 * The features a plan can switch on or off.
 *
 * A plan's own fields (name, prices, limits, highlights) are all data the
 * operator edits; this list is the one part that lives in code, because every
 * key here is checked by @RequireFeature() on real endpoints. Adding a key is
 * adding a line here plus the decorator where it applies. Removing one would
 * leave plans carrying a key that gates nothing, so keys are only ever added.
 *
 * The web app labels these from plans.json ("features.<key>").
 */
export const PLAN_FEATURES = [
    // Creating, copying and changing the permissions of company roles.
    "custom_roles",
    // Editing contract / reservation / receipt templates.
    "custom_document_templates",
    // Opening branches beyond the one every company starts with.
    "multiple_branches",
    // Excel export of payments, receivables and the sales funnel.
    "excel_export",
    // Importing units from a spreadsheet.
    "bulk_import",
] as const;

export type PlanFeature = (typeof PLAN_FEATURES)[number];

export function isPlanFeature(value: string): value is PlanFeature {
    return (PLAN_FEATURES as readonly string[]).includes(value);
}
