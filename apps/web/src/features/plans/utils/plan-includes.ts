import {PLAN_FEATURES, type Plan, type PlanFeature} from "../types/plan.types";

/**
 * The features to list on a plan's card. A line such as "Всё из Business"
 * already stands for that plan's features, so among `plans` they aren't
 * listed again. Recognised by the line ending in another plan's name,
 * whatever language it is written in.
 */
export function featuresToList(plan: Plan, plans: Plan[] = []): PlanFeature[] {
    const covered = plans
        .filter((other) => other.id !== plan.id && plan.highlights.some((line) => line.trim().endsWith(` ${other.name}`)))
        .flatMap((other) => other.features);

    return PLAN_FEATURES.filter((feature) => plan.features.includes(feature) && !covered.includes(feature));
}
