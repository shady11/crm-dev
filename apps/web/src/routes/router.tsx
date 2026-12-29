import {createBrowserRouter} from "react-router-dom";
import {AppLayout} from "@/components/layout/app-layout";
import {LoginPage} from "@/features/auth/pages/login-page";
import {ChangePasswordPage} from "@/features/auth/pages/change-password-page";
import {ProtectedRoute} from "@/features/auth/pages/protected-route";
import {NotFoundPage} from "@/components/shared/not-found-page";
import {projectsRoutes} from "@/features/projects/projects.routes";
import {usersRoutes} from "@/features/users/users.routes";
import {branchesRoutes} from "@/features/branches/branches.routes";
import {paths} from "@/routes/paths";
import {LeadsPage} from "@/features/leads";
import {InstagramInboxPage} from "@/features/instagram/pages/instagram-inbox-page";
import {SupportPage} from "@/features/support/pages/support-page";
import {dealsRoutes} from "@/features/deals/deals.routes.tsx";
import {paymentsRoutes} from "@/features/payments/payments.routes.tsx";
import {priceChangesRoutes} from "@/features/units/price-changes.routes.tsx";
import {documentTemplatesRoutes} from "@/features/document-templates/document-templates.routes.tsx";
import {tasksRoutes} from "@/features/tasks/tasks.routes.tsx";
import {clientsRoutes} from "@/features/clients/clients.routes.tsx";
import {DashboardPage} from "@/features/dashboard/pages/dashboard-page.tsx";
import {companiesRoutes} from "@/features/companies/companies.routes";
import {companySettingsRoutes} from "@/features/companies/company-settings.routes";
import {settingOptionsRoutes} from "@/features/setting-options/setting-options.routes";
import {plansRoutes} from "@/features/plans/plans.routes";
import {ProfilePage} from "@/features/auth/pages/profile-page";
import {UnitInfoSheetPage} from "@/features/units/pages/unit-info-sheet-page";
import {auditLogRoutes, loginActivityRoutes} from "@/features/audit-log/audit-log.routes";
import {activitiesRoutes} from "@/features/activities/activities.routes";
import {RoleLanding} from "@/features/auth/pages/role-landing";
import {RoleGuard} from "@/features/auth/pages/role-guard";
import {rbacRoutes} from "@/features/rbac/rbac.routes";
import {superAdminDashboardRoutes} from "@/features/super-admin-dashboard/super-admin-dashboard.routes";

export const router = createBrowserRouter([
    { path: paths.login, element: <LoginPage /> },
    {
        element: <ProtectedRoute />,
        children: [
            // SM-C1: a print-ready unit info sheet, deliberately outside
            // AppLayout — no sidebar/nav chrome to keep the printed page
            // (and its browser print-to-PDF output) to one clean sheet.
            { path: "units/:unitId/info-sheet", element: <UnitInfoSheetPage /> },
            // SA-6: outside AppLayout, like the info sheet: nothing else works yet.
            { path: paths.changePassword, element: <ChangePasswordPage /> },
            {
                path: "/",
                element: <AppLayout />,
                children: [
                    // Per-role, because a SUPER_ADMIN has no company and every
                    // tenant page 403s for them.
                    { index: true, element: <RoleLanding /> },
                    {
                        path: "dashboard",
                        element: <RoleGuard feature="dashboard" />,
                        children: [{ index: true, element: <DashboardPage /> }],
                    },
                    superAdminDashboardRoutes,
                    companiesRoutes,
                    settingOptionsRoutes,
                    plansRoutes,
                    companySettingsRoutes,
                    // SM-A1: self-service name/phone edit, open to every role —
                    // unlike companySettingsRoutes above, no RoleGuard here.
                    {path: "profile", element: <ProfilePage />},
                    // Everyone may write to support; the operator answers there.
                    {path: "support", element: <SupportPage />},
                    auditLogRoutes,
                    loginActivityRoutes,
                    activitiesRoutes,
                    {
                        path: "leads",
                        element: <RoleGuard feature="leads" />,
                        children: [
                            { index: true, element: <LeadsPage /> },
                            // Private chats too, so only for whoever hands leads out.
                            {
                                path: "instagram",
                                element: <RoleGuard feature="instagramInbox" />,
                                children: [{ index: true, element: <InstagramInboxPage /> }],
                            },
                        ],
                    },
                    clientsRoutes,
                    projectsRoutes,
                    dealsRoutes,
                    paymentsRoutes,
                    priceChangesRoutes,
                    documentTemplatesRoutes,
                    usersRoutes,
                    rbacRoutes,
                    branchesRoutes,
                    tasksRoutes,
                    { path: "*", element: <NotFoundPage /> },
                ],
            },
        ],
    },
    { path: "*", element: <NotFoundPage /> },
]);