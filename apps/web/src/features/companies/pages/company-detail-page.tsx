import {roleLabel} from "@/features/rbac/utils/role-label.ts";
import {useState} from "react";
import {useNavigate, useParams} from "react-router-dom";
import {useMutation, useQuery, useQueryClient} from "@tanstack/react-query";
import {toast} from "@/components/ui/toast.tsx";
import {EyeIcon, KeyIcon, PauseCircleIcon, PencilSimpleIcon, PlayCircleIcon, TrashIcon} from "@phosphor-icons/react";
import {DotsThreeVerticalIcon} from "@/components/ui/line-icons.tsx";
import {useTranslation} from "react-i18next";
import {Badge} from "@/components/ui/badge.tsx";
import {Button} from "@/components/ui/button.tsx";
import {DetailPageHeader} from "@/components/shared/detail-page-header.tsx";
import {Menu, MenuContent, MenuItem, MenuTrigger} from "@/components/ui/menu.tsx";
import {Card, CardContent, CardHeader, CardTitle} from "@/components/ui/card.tsx";
import {DataList, DataListItem, DataListItemLabel, DataListItemValue} from "@/components/ui/data-list.tsx";
import {Table, TableBody, TableCell, TableHead, TableHeader, TableRow} from "@/components/ui/table.tsx";
import {Spinner} from "@/components/ui/spinner.tsx";
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "@/components/ui/alert-dialog.tsx";
import {Dialog, DialogBody, DialogContent, DialogFooter, DialogHeader, DialogTitle} from "@/components/ui/dialog.tsx";
import {formatDate} from "@/utils/date-formatter";
import {authStorage} from "@/features/auth/utils/auth-storage";
import {landingPathFor} from "@/features/auth/access";
import {CompanyPlanCard} from "@/features/plans/components/company-plan-card.tsx";
import {
    getCompany,
    impersonateCompanyUser,
    reactivateCompanyUser,
    resetCompanyUserPassword,
    type ResetCompanyUserPasswordResult,
} from "../api/companies.api";
import {isSuspended} from "../types/company.types";
import {useCompanyActions} from "../hooks/use-company-actions";
import type {CompanyUser} from "../types/company.types";
import {GeneratedPassword} from "../components/generated-password";
import {DeactivateCompanyUserDialog} from "../components/deactivate-company-user-dialog";

type PendingUserAction = {action: "reactivate" | "resetPassword"; user: CompanyUser} | null;

export function CompanyDetailPage() {
    const {companyId} = useParams<{companyId: string}>();
    const {t, i18n} = useTranslation(["companies", "users"]);
    const queryClient = useQueryClient();
    const navigate = useNavigate();
    const [pending, setPending] = useState<PendingUserAction>(null);
    const [pendingDeactivate, setPendingDeactivate] = useState<CompanyUser | null>(null);
    const [resetResult, setResetResult] = useState<ResetCompanyUserPasswordResult | null>(null);
    const [pendingImpersonate, setPendingImpersonate] = useState<CompanyUser | null>(null);
    // SA-12: the same actions as on the list, on the company's own page.
    const actions = useCompanyActions({onDeleted: () => navigate("/companies")});

    const company = useQuery({
        queryKey: ["companies", companyId],
        queryFn: () => getCompany(companyId as string),
        enabled: Boolean(companyId),
    });

    const userAction = useMutation<unknown, Error, NonNullable<PendingUserAction>>({
        mutationFn: ({action, user}: NonNullable<PendingUserAction>) =>
            action === "reactivate"
                ? reactivateCompanyUser(companyId as string, user.id)
                : resetCompanyUserPassword(companyId as string, user.id),
        onSuccess: (result, {action, user}) => {
            void queryClient.invalidateQueries({queryKey: ["companies", companyId]});
            setPending(null);

            if (action === "resetPassword") {
                // Held in state, not a toast: shown once, and a toast that
                // auto-dismisses would lose it.
                setResetResult(result as ResetCompanyUserPasswordResult);
            } else {
                toast.success({
                    title: t("detail.usersCard.toasts.reactivated", {ns: "companies", name: user.fullName}),
                });
            }
        },
        onError: () => toast.error({title: t("detail.usersCard.toasts.actionError", {ns: "companies"})}),
    });

    const impersonate = useMutation({
        mutationFn: (user: CompanyUser) => impersonateCompanyUser(companyId as string, user.id),
        onSuccess: (result) => {
            const currentToken = authStorage.getToken();
            // SA-5: remember this page, to come back to when it ends.
            if (currentToken) authStorage.stashImpersonatorToken(currentToken, `/companies/${companyId}`);

            authStorage.setToken(result.accessToken);
            void queryClient.invalidateQueries({queryKey: ["auth", "me"]});
            setPendingImpersonate(null);
            navigate(landingPathFor(result.user));
        },
        onError: () => toast.error({title: t("detail.usersCard.toasts.actionError", {ns: "companies"})}),
    });

    if (company.isLoading) {
        return (
            <div className="flex h-64 items-center justify-center">
                <Spinner />
            </div>
        );
    }

    if (!company.data) {
        return <p className="text-muted-foreground">{t("detail.notFound", {ns: "companies"})}</p>;
    }

    const data = company.data;
    const suspended = isSuspended(data);

    const userStatus = (isActive: boolean) => (
        <Badge variant="secondary" className={isActive ? "bg-emerald-500" : "bg-gray-400"}>
            {isActive ? t("status.active", {ns: "users"}) : t("status.inactive", {ns: "users"})}
        </Badge>
    );

    const userActions = (user: (typeof data.users)[number]) => (
        <div className="flex justify-end gap-1">
            {user.isActive ? (
                <Button
                    size="icon-sm"
                    variant="ghost"
                    aria-label={t("detail.usersCard.rowActions.impersonate", {
                        ns: "companies",
                        name: user.fullName,
                    })}
                    onClick={() => setPendingImpersonate(user)}
                >
                    <EyeIcon className="size-3.5" />
                </Button>
            ) : null}
            <Button
                size="icon-sm"
                variant="ghost"
                aria-label={
                    user.isActive
                        ? t("detail.usersCard.rowActions.deactivate", {
                              ns: "companies",
                              name: user.fullName,
                          })
                        : t("detail.usersCard.rowActions.reactivate", {
                              ns: "companies",
                              name: user.fullName,
                          })
                }
                onClick={() =>
                    user.isActive
                        ? setPendingDeactivate(user)
                        : setPending({action: "reactivate", user})
                }
            >
                {user.isActive ? (
                    <PauseCircleIcon className="size-3.5" />
                ) : (
                    <PlayCircleIcon className="size-3.5" />
                )}
            </Button>
            <Button
                size="icon-sm"
                variant="ghost"
                aria-label={t("detail.usersCard.rowActions.resetPassword", {
                    ns: "companies",
                    name: user.fullName,
                })}
                onClick={() => setPending({action: "resetPassword", user})}
            >
                <KeyIcon className="size-3.5" />
            </Button>
        </div>
    );

    // Phones: a user's actions behind one ⋮ menu instead of three icon buttons.
    const userMenu = (user: (typeof data.users)[number]) => (
        <Menu positioning={{placement: "bottom-end"}}>
            <MenuTrigger asChild>
                <Button size="icon-sm" variant="ghost" aria-label={t("actions.moreActions", {ns: "common"})}>
                    <DotsThreeVerticalIcon className="size-4" />
                </Button>
            </MenuTrigger>
            <MenuContent className="w-52">
                {user.isActive ? (
                    <MenuItem value="impersonate" onClick={() => setPendingImpersonate(user)}>
                        <EyeIcon />
                        {t("detail.usersCard.confirmDialog.impersonate.confirm", {ns: "companies"})}
                    </MenuItem>
                ) : null}
                <MenuItem value="resetPassword" onClick={() => setPending({action: "resetPassword", user})}>
                    <KeyIcon />
                    {t("detail.usersCard.confirmDialog.resetPassword.confirm", {ns: "companies"})}
                </MenuItem>
                <MenuItem
                    value="toggle"
                    variant={user.isActive ? "destructive" : "default"}
                    onClick={() => (user.isActive ? setPendingDeactivate(user) : setPending({action: "reactivate", user}))}
                >
                    {user.isActive ? <PauseCircleIcon /> : <PlayCircleIcon />}
                    {user.isActive
                        ? t("detail.usersCard.confirmDialog.deactivate.confirm", {ns: "companies"})
                        : t("detail.usersCard.confirmDialog.reactivate.confirm", {ns: "companies"})}
                </MenuItem>
            </MenuContent>
        </Menu>
    );

    return (
        <div className="space-y-6">
            <DetailPageHeader
                backTo="/companies"
                title={data.name}
                meta={
                    <Badge variant={suspended ? "destructive" : "secondary"} className={suspended ? undefined : "bg-emerald-500"}>
                        {suspended ? t("status.suspended", {ns: "companies"}) : t("status.active", {ns: "companies"})}
                    </Badge>
                }
                actions={
                    <>
                        {/* From md up the actions as buttons; on phones behind one ⋮ menu. */}
                        <div className="hidden items-center gap-2 md:flex">
                            <Button onClick={() => actions.request("edit", data)}>
                                <PencilSimpleIcon className="size-3.5" />
                                {t("detail.actions.edit", {ns: "companies"})}
                            </Button>
                            <Button
                                variant={suspended ? "secondary" : "destructive"}
                                onClick={() => actions.request(suspended ? "resume" : "suspend", data)}
                            >
                                {suspended ? <PlayCircleIcon className="size-3.5" /> : <PauseCircleIcon className="size-3.5" />}
                                {suspended
                                    ? t("confirmDialog.resume.confirm", {ns: "companies"})
                                    : t("confirmDialog.suspend.confirm", {ns: "companies"})}
                            </Button>
                            {/* SA-3: only a suspended company can be deleted. */}
                            <Button
                                variant="destructive"
                                disabled={!suspended}
                                title={suspended ? undefined : t("page.rowActions.deleteNeedsSuspend", {ns: "companies", name: data.name})}
                                onClick={() => actions.request("delete", data)}
                            >
                                <TrashIcon className="size-3.5" />
                                {t("confirmDialog.delete.confirm", {ns: "companies"})}
                            </Button>
                        </div>
                        <Menu positioning={{placement: "bottom-end"}}>
                            <MenuTrigger asChild>
                                <Button size="icon-sm" variant="outline" className="md:hidden" aria-label={t("actions.moreActions", {ns: "common"})}>
                                    <DotsThreeVerticalIcon className="size-4" />
                                </Button>
                            </MenuTrigger>
                            <MenuContent className="w-44">
                                <MenuItem value="edit" onClick={() => actions.request("edit", data)}>
                                    <PencilSimpleIcon />
                                    {t("detail.actions.edit", {ns: "companies"})}
                                </MenuItem>
                                <MenuItem value="suspend" onClick={() => actions.request(suspended ? "resume" : "suspend", data)}>
                                    {suspended ? <PlayCircleIcon /> : <PauseCircleIcon />}
                                    {suspended
                                        ? t("confirmDialog.resume.confirm", {ns: "companies"})
                                        : t("confirmDialog.suspend.confirm", {ns: "companies"})}
                                </MenuItem>
                                <MenuItem
                                    value="delete"
                                    variant="destructive"
                                    disabled={!suspended}
                                    onClick={() => actions.request("delete", data)}
                                >
                                    <TrashIcon />
                                    {t("confirmDialog.delete.confirm", {ns: "companies"})}
                                </MenuItem>
                            </MenuContent>
                        </Menu>
                    </>
                }
            />

            {actions.dialogs}

            {suspended ? (
                <Card className="border-destructive/40">
                    <CardContent className="py-4 text-sm">
                        {t("detail.suspendedBanner", {
                            ns: "companies",
                            date: formatDate(data.suspendedAt as string, i18n.language).date,
                        })}
                    </CardContent>
                </Card>
            ) : null}

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <Stat label={t("detail.stats.projects", {ns: "companies"})} value={data.stats.projects} />
                <Stat label={t("detail.stats.units", {ns: "companies"})} value={data.stats.units} />
                <Stat label={t("detail.stats.clients", {ns: "companies"})} value={data.stats.clients} />
                <Stat label={t("detail.stats.leads", {ns: "companies"})} value={data.stats.leads} />
                <Stat label={t("detail.stats.deals", {ns: "companies"})} value={data.stats.deals} />
                <Stat
                    label={t("detail.stats.activeDeals", {ns: "companies"})}
                    value={data.stats.activeDeals}
                    hint={t("detail.stats.activeDealsHint", {ns: "companies"})}
                />
                <Stat label={t("detail.stats.users", {ns: "companies"})} value={data.stats.users} />
                <Stat
                    label={t("detail.stats.activeUsers", {ns: "companies"})}
                    value={data.stats.activeUsers}
                />
            </div>

            <div className="grid items-start gap-4 lg:grid-cols-[1fr_2fr]">
                <div className="space-y-4">
                    <Card>
                        <CardHeader>
                            <CardTitle>{t("detail.settings.title", {ns: "companies"})}</CardTitle>
                        </CardHeader>
                        <CardContent>
                            <DataList className="divide-y">
                                <Row label={t("detail.settings.currency", {ns: "companies"})} value={data.currency} />
                                <Row label={t("detail.settings.locale", {ns: "companies"})} value={data.locale} />
                                <Row label={t("detail.settings.timezone", {ns: "companies"})} value={data.timezone} />
                                <Row label={t("detail.settings.phone", {ns: "companies"})} value={data.phone} />
                                <Row label={t("detail.settings.address", {ns: "companies"})} value={data.address} />
                                <Row
                                    label={t("detail.settings.created", {ns: "companies"})}
                                    value={formatDate(data.createdAt, i18n.language).date}
                                />
                            </DataList>
                        </CardContent>
                    </Card>

                    <CompanyPlanCard companyId={data.id} />
                </div>

                <Card>
                    <CardHeader>
                        <CardTitle>{t("detail.usersCard.title", {ns: "companies"})}</CardTitle>
                    </CardHeader>
                    <CardContent>
                        {data.users.length === 0 ? (
                            <p className="text-muted-foreground text-sm">
                                {t("detail.usersCard.empty", {ns: "companies"})}
                            </p>
                        ) : (
                            <>
                            {/* On phones a row per user instead of a table that's cut off. */}
                            <div className="divide-y md:hidden">
                                {data.users.map((user) => (
                                    <div key={user.id} className="flex items-start justify-between gap-3 py-3 first:pt-0 last:pb-0">
                                        <div className="min-w-0 space-y-1">
                                            <p className="truncate font-medium">{user.fullName}</p>
                                            <p className="truncate text-xs text-muted-foreground">{user.email}</p>
                                            <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                                                {roleLabel(t, user.role.name)}
                                                {userStatus(user.isActive)}
                                            </div>
                                        </div>
                                        {userMenu(user)}
                                    </div>
                                ))}
                            </div>
                            <Table className="hidden md:table">
                                <TableHeader>
                                    <TableRow>
                                        <TableHead>
                                            {t("detail.usersCard.headers.name", {ns: "companies"})}
                                        </TableHead>
                                        <TableHead>
                                            {t("detail.usersCard.headers.role", {ns: "companies"})}
                                        </TableHead>
                                        <TableHead>
                                            {t("detail.usersCard.headers.status", {ns: "companies"})}
                                        </TableHead>
                                        <TableHead className="w-0" />
                                    </TableRow>
                                </TableHeader>
                                <TableBody>
                                    {data.users.map((user) => (
                                        <TableRow key={user.id}>
                                            <TableCell>
                                                <div className="font-medium">{user.fullName}</div>
                                                <div className="text-muted-foreground text-xs">{user.email}</div>
                                            </TableCell>
                                            <TableCell>
                                                {roleLabel(t, user.role.name)}
                                            </TableCell>
                                            <TableCell>
                                                {userStatus(user.isActive)}
                                            </TableCell>
                                            <TableCell>
                                                {userActions(user)}
                                            </TableCell>
                                        </TableRow>
                                    ))}
                                </TableBody>
                            </Table>
                            </>
                        )}
                    </CardContent>
                </Card>
            </div>

            <UserActionConfirmDialog
                pending={pending}
                isPending={userAction.isPending}
                onCancel={() => setPending(null)}
                onConfirm={() => pending && userAction.mutate(pending)}
            />

            <DeactivateCompanyUserDialog
                companyId={companyId as string}
                user={pendingDeactivate}
                users={company.data?.users ?? []}
                onClose={() => setPendingDeactivate(null)}
                onDone={(user) => {
                    void queryClient.invalidateQueries({queryKey: ["companies", companyId]});
                    setPendingDeactivate(null);
                    toast.success({
                        title: t("detail.usersCard.toasts.deactivated", {ns: "companies", name: user.fullName}),
                    });
                }}
            />

            <ResetPasswordResultDialog result={resetResult} onClose={() => setResetResult(null)} />

            <ImpersonateConfirmDialog
                user={pendingImpersonate}
                isPending={impersonate.isPending}
                onCancel={() => setPendingImpersonate(null)}
                onConfirm={() => pendingImpersonate && impersonate.mutate(pendingImpersonate)}
            />
        </div>
    );
}

function Stat({label, value, hint}: {label: string; value: number; hint?: string}) {
    return (
        <Card>
            <CardContent>
                <div className="text-muted-foreground text-sm">{label}</div>
                <div className="mt-1.5 text-3xl font-semibold tracking-tight tabular-nums">{value}</div>
                {hint ? <div className="text-muted-foreground/70 mt-0.5 text-[11px]">{hint}</div> : null}
            </CardContent>
        </Card>
    );
}

function Row({label, value}: {label: string; value: string | null}) {
    return (
        <DataListItem className="py-2">
            <DataListItemLabel>{label}</DataListItemLabel>
            <DataListItemValue className="text-right">{value || "—"}</DataListItemValue>
        </DataListItem>
    );
}

function useUserActionCopy() {
    const {t} = useTranslation("companies");
    return {
        reactivate: {
            title: t("detail.usersCard.confirmDialog.reactivate.title"),
            body: t("detail.usersCard.confirmDialog.reactivate.body"),
            confirm: t("detail.usersCard.confirmDialog.reactivate.confirm"),
        },
        resetPassword: {
            title: t("detail.usersCard.confirmDialog.resetPassword.title"),
            body: t("detail.usersCard.confirmDialog.resetPassword.body"),
            confirm: t("detail.usersCard.confirmDialog.resetPassword.confirm"),
        },
    } as const;
}

function UserActionConfirmDialog({
    pending,
    isPending,
    onCancel,
    onConfirm,
}: {
    pending: PendingUserAction;
    isPending: boolean;
    onCancel(): void;
    onConfirm(): void;
}) {
    const {t} = useTranslation("companies");
    const {t: tCommon} = useTranslation("common");
    const COPY = useUserActionCopy();
    const copy = pending ? COPY[pending.action] : null;

    return (
        <AlertDialog open={pending !== null} onOpenChange={({open}) => !open && onCancel()}>
            <AlertDialogContent>
                <AlertDialogHeader>
                    <AlertDialogTitle>{copy?.title}</AlertDialogTitle>
                    <AlertDialogDescription>
                        {pending ? (
                            <>
                                <span className="font-medium">{pending.user.fullName}</span> — {copy?.body}
                            </>
                        ) : null}
                    </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                    <AlertDialogCancel disabled={isPending}>{tCommon("actions.cancel")}</AlertDialogCancel>
                    <AlertDialogAction disabled={isPending} onClick={onConfirm}>
                        {isPending ? t("confirmDialog.working") : copy?.confirm}
                    </AlertDialogAction>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    );
}

function ResetPasswordResultDialog({
    result,
    onClose,
}: {
    result: ResetCompanyUserPasswordResult | null;
    onClose(): void;
}) {
    const {t} = useTranslation("companies");

    return (
        <Dialog open={result !== null} onOpenChange={({open}) => !open && onClose()}>
            <DialogContent>
                <DialogHeader>
                    <DialogTitle>{t("detail.usersCard.resetResult.title")}</DialogTitle>
                </DialogHeader>
                <DialogBody className="space-y-3 text-sm">
                    <p>
                        {t("detail.usersCard.resetResult.email")}{" "}
                        <span className="font-medium">{result?.email}</span>
                    </p>
                    <div className="space-y-1">
                        <p className="text-muted-foreground">{t("detail.usersCard.resetResult.passwordLabel")}</p>
                        {result ? <GeneratedPassword value={result.generatedPassword} /> : null}
                        <p className="text-muted-foreground">{t("detail.usersCard.resetResult.passwordHint")}</p>
                    </div>
                </DialogBody>
                <DialogFooter>
                    <Button onClick={onClose}>{t("detail.usersCard.resetResult.confirm")}</Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}

function ImpersonateConfirmDialog({
    user,
    isPending,
    onCancel,
    onConfirm,
}: {
    user: CompanyUser | null;
    isPending: boolean;
    onCancel(): void;
    onConfirm(): void;
}) {
    const {t} = useTranslation("companies");
    const {t: tCommon} = useTranslation("common");

    return (
        <AlertDialog open={user !== null} onOpenChange={({open}) => !open && onCancel()}>
            <AlertDialogContent>
                <AlertDialogHeader>
                    <AlertDialogTitle>{t("detail.usersCard.confirmDialog.impersonate.title")}</AlertDialogTitle>
                    <AlertDialogDescription>
                        {user ? (
                            <>
                                <span className="font-medium">{user.fullName}</span> —{" "}
                                {t("detail.usersCard.confirmDialog.impersonate.body")}
                            </>
                        ) : null}
                    </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                    <AlertDialogCancel disabled={isPending}>{tCommon("actions.cancel")}</AlertDialogCancel>
                    <AlertDialogAction disabled={isPending} onClick={onConfirm}>
                        {isPending
                            ? t("confirmDialog.working")
                            : t("detail.usersCard.confirmDialog.impersonate.confirm")}
                    </AlertDialogAction>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    );
}
