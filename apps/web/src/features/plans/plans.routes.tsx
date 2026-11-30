import {lazy} from "react";
import type {RouteObject} from "react-router-dom";
import {RoleGuard} from "@/features/auth/pages/role-guard";

const PlansPage = lazy(() => import("./pages/plans-page").then((m) => ({default: m.PlansPage})));

export const plansRoutes: RouteObject = {
    path: "plans",
    element: <RoleGuard feature="plans" />,
    children: [{index: true, element: <PlansPage />}],
};
