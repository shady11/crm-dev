import {useState} from "react";
import {createListCollection} from "@ark-ui/react";
import {useMutation, useQuery, useQueryClient} from "@tanstack/react-query";
import {useTranslation} from "react-i18next";
import {TriangleAlert} from "lucide-react";
import {Alert, AlertDescription, AlertTitle} from "@/components/ui/alert.tsx";
import {Badge} from "@/components/ui/badge.tsx";
import {Button} from "@/components/ui/button.tsx";
import {Collapsible, CollapsibleContent, CollapsibleIndicator, CollapsibleTrigger} from "@/components/ui/collapsible.tsx";
import {
    Dialog,
    DialogClose,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog.tsx";
import {Input} from "@/components/ui/input.tsx";
import {Select, SelectContent, SelectItem, SelectTrigger, SelectValue} from "@/components/ui/select.tsx";
import {Spinner} from "@/components/ui/spinner.tsx";
import {toast} from "@/components/ui/toast.tsx";
import {PageError} from "@/components/shared/page-query-state.tsx";
import {useCan} from "@/features/auth/hooks/use-can.ts";
import {useBranchesFilter} from "@/features/branches/hooks/use-branches-filter.ts";
import {useManagers} from "@/features/users/hooks/use-managers.ts";
import {
    connectInstagram,
    disconnectInstagram,
    getInstagramAccounts,
    type InstagramAccount,
    type InstagramRouting,
    updateInstagramAccount,
} from "@/features/instagram/api/instagram.api.ts";
import {apiErrorMessage} from "@/lib/api-error.ts";
import {formatDate} from "@/utils/date-formatter.ts";

const ACCOUNTS_KEY = ["instagram", "accounts"];
const NOBODY = "none";

/** Instagram in the list of integrations; opens to its accounts. */
export function InstagramIntegration() {
    const {t} = useTranslation("instagram");
    const query = useQuery({queryKey: ACCOUNTS_KEY, queryFn: getInstagramAccounts});

    return (
        <Collapsible className="rounded-lg border">
            <CollapsibleTrigger className="flex w-full items-start gap-3 p-4 text-left">
                <InstagramIcon />
                <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-2">
                        <span className="font-medium">{t("settings.title")}</span>
                        {query.data && <StatusBadge accounts={query.data.accounts} />}
                    </span>
                    <span className="block text-sm text-muted-foreground">{t("settings.description")}</span>
                </span>
                <CollapsibleIndicator className="text-muted-foreground [&_svg]:size-5" />
            </CollapsibleTrigger>
            <CollapsibleContent className="space-y-5 border-t p-4">
                {query.isLoading ? (
                    <Spinner className="mx-auto my-10 size-5" />
                ) : !query.data ? (
                    <PageError onRetry={() => void query.refetch()} />
                ) : (
                    <Accounts {...query.data} />
                )}
            </CollapsibleContent>
        </Collapsible>
    );
}

function StatusBadge({accounts}: {accounts: InstagramAccount[]}) {
    const {t} = useTranslation("settings");
    if (accounts.length === 0) return <Badge variant="secondary">{t("integrations.notConnected")}</Badge>;
    if (accounts.some((account) => account.lastError)) return <Badge variant="destructive">{t("integrations.needsAttention")}</Badge>;
    return <Badge variant="success">{t("integrations.connected")}</Badge>;
}

/** lucide-react has no brand icons. */
function InstagramIcon() {
    return (
        <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" className="mt-0.5 size-5 shrink-0">
            <rect x="2" y="2" width="20" height="20" rx="5" />
            <circle cx="12" cy="12" r="4" />
            <path d="M17.5 6.5h.01" />
        </svg>
    );
}

function Accounts({accounts, agentConfigured}: {accounts: InstagramAccount[]; agentConfigured: boolean}) {
    const {t} = useTranslation("instagram");
    const canEdit = useCan()("company_settings.edit");

    return (
        <>
            {agentConfigured ? (
                <p className="text-sm text-muted-foreground">{t("settings.agentOn")}</p>
            ) : (
                <Alert variant="warning">
                    <TriangleAlert />
                    <AlertTitle>{t("settings.agentOffTitle")}</AlertTitle>
                    <AlertDescription>{t("settings.agentOffDescription")}</AlertDescription>
                </Alert>
            )}
            {accounts.map((account) => (
                <AccountCard key={account.id} account={account} canEdit={canEdit} />
            ))}
            {canEdit && <ConnectForm hasAccounts={accounts.length > 0} />}
        </>
    );
}

function AccountCard({account, canEdit}: {account: InstagramAccount; canEdit: boolean}) {
    const {t, i18n} = useTranslation("instagram");
    const queryClient = useQueryClient();
    const [confirming, setConfirming] = useState(false);
    const refresh = () => queryClient.invalidateQueries({queryKey: ACCOUNTS_KEY});

    const updateMutation = useMutation({
        mutationFn: (routing: InstagramRouting) => updateInstagramAccount(account.id, routing),
        onSuccess: async () => {
            await refresh();
            toast.success({title: t("settings.saved")});
        },
        onError: (error) => toast.error({title: t("settings.saveError"), description: apiErrorMessage(error)}),
    });
    const disconnectMutation = useMutation({
        mutationFn: () => disconnectInstagram(account.id),
        onSuccess: async () => {
            setConfirming(false);
            await refresh();
        },
        onError: (error) => toast.error({title: t("settings.saveError"), description: apiErrorMessage(error)}),
    });

    const synced = account.lastSyncedAt ? formatDate(account.lastSyncedAt, i18n.language) : null;

    return (
        <div className="space-y-4 rounded-lg border border-secondary p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                    <p className="font-medium">@{account.username}</p>
                    <p className="text-sm text-muted-foreground">
                        {synced ? t("settings.lastSync", {date: synced.date, time: synced.time}) : t("settings.neverSynced")}
                    </p>
                </div>
                {canEdit && (
                    <Button variant="outline" size="sm" onClick={() => setConfirming(true)}>
                        {t("settings.disconnect")}
                    </Button>
                )}
            </div>
            {account.lastError && (
                <Alert variant="destructive">
                    <TriangleAlert />
                    <AlertTitle>{t("settings.syncError")}</AlertTitle>
                    <AlertDescription>{account.lastError}</AlertDescription>
                </Alert>
            )}
            <RoutingFields
                value={{branchId: account.branch?.id ?? null, managerId: account.manager?.id ?? null}}
                disabled={!canEdit || updateMutation.isPending}
                onChange={(routing) => updateMutation.mutate(routing)}
            />

            <Dialog open={confirming} onOpenChange={({open}) => setConfirming(open)}>
                <DialogContent className="sm:max-w-md">
                    <DialogHeader>
                        <DialogTitle>{t("settings.disconnectTitle", {username: account.username})}</DialogTitle>
                        <DialogDescription>{t("settings.disconnectDescription")}</DialogDescription>
                    </DialogHeader>
                    <DialogFooter>
                        <DialogClose asChild>
                            <Button variant="secondary">{t("common:actions.cancel")}</Button>
                        </DialogClose>
                        <Button variant="destructive" disabled={disconnectMutation.isPending} onClick={() => disconnectMutation.mutate()}>
                            {t("settings.disconnect")}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </div>
    );
}

function ConnectForm({hasAccounts}: {hasAccounts: boolean}) {
    const {t} = useTranslation("instagram");
    const queryClient = useQueryClient();
    const [accessToken, setAccessToken] = useState("");
    const [routing, setRouting] = useState<InstagramRouting>({branchId: null, managerId: null});

    const connectMutation = useMutation({
        mutationFn: () => connectInstagram({accessToken: accessToken.trim(), ...routing}),
        onSuccess: async (account) => {
            setAccessToken("");
            setRouting({branchId: null, managerId: null});
            await queryClient.invalidateQueries({queryKey: ACCOUNTS_KEY});
            toast.success({title: t("settings.connected", {username: account.username})});
        },
        onError: (error) => toast.error({title: t("settings.connectError"), description: apiErrorMessage(error)}),
    });

    return (
        <form
            className="space-y-4 rounded-lg border border-secondary p-4"
            onSubmit={(event) => {
                event.preventDefault();
                connectMutation.mutate();
            }}
        >
            <p className="font-medium">{hasAccounts ? t("settings.connectAnother") : t("settings.connectTitle")}</p>
            <ol className="list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
                <li>{t("settings.step1")}</li>
                <li>{t("settings.step2")}</li>
                <li>{t("settings.step3")}</li>
            </ol>
            <label className="block space-y-1.5">
                <span className="text-sm font-medium">{t("settings.token")}</span>
                <Input
                    type="password"
                    autoComplete="off"
                    aria-label={t("settings.token")}
                    value={accessToken}
                    onChange={(event) => setAccessToken(event.target.value)}
                />
            </label>
            <RoutingFields value={routing} disabled={connectMutation.isPending} onChange={setRouting} />
            <Button type="submit" disabled={!accessToken.trim() || connectMutation.isPending}>
                {connectMutation.isPending ? t("settings.connecting") : t("settings.connect")}
            </Button>
        </form>
    );
}

/** The branch and manager new leads go to. A manager brings their own branch. */
function RoutingFields({value, disabled, onChange}: {
    value: InstagramRouting;
    disabled: boolean;
    onChange(value: InstagramRouting): void;
}) {
    const {t} = useTranslation("instagram");
    const canViewBranches = useCan()("branches.view");
    const branches = useBranchesFilter(canViewBranches);
    const managers = useManagers();
    const candidates = managers.data.filter((m) => !value.branchId || !m.branchId || m.branchId === value.branchId);

    return (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {canViewBranches && (
                <Picker
                    label={t("settings.branch")}
                    empty={t("settings.noBranch")}
                    items={branches.data.map((b) => ({value: b.id, label: b.name}))}
                    value={value.branchId}
                    disabled={disabled}
                    onChange={(branchId) => {
                        const manager = managers.data.find((m) => m.id === value.managerId);
                        const stays = !manager?.branchId || manager.branchId === branchId;
                        onChange({branchId, managerId: stays ? value.managerId : null});
                    }}
                />
            )}
            <Picker
                label={t("settings.manager")}
                empty={t("settings.noManager")}
                items={candidates.map((m) => ({value: m.id, label: m.fullName}))}
                value={value.managerId}
                disabled={disabled}
                onChange={(managerId) => {
                    const manager = managers.data.find((m) => m.id === managerId);
                    onChange({managerId, branchId: manager?.branchId ?? value.branchId});
                }}
            />
        </div>
    );
}

function Picker({label, empty, items, value, disabled, onChange}: {
    label: string;
    empty: string;
    items: {value: string; label: string}[];
    value: string | null;
    disabled: boolean;
    onChange(value: string | null): void;
}) {
    const collection = createListCollection({items: [{value: NOBODY, label: empty}, ...items]});
    return (
        <div className="space-y-1.5">
            <span className="text-sm font-medium">{label}</span>
            <Select
                collection={collection}
                disabled={disabled}
                value={[value ?? NOBODY]}
                onValueChange={({value: next}) => onChange(!next[0] || next[0] === NOBODY ? null : next[0])}
            >
                <SelectTrigger className="w-full" aria-label={label}>
                    <SelectValue />
                </SelectTrigger>
                <SelectContent>
                    {collection.items.map((item) => (
                        <SelectItem key={item.value} item={item}>{item.label}</SelectItem>
                    ))}
                </SelectContent>
            </Select>
        </div>
    );
}
