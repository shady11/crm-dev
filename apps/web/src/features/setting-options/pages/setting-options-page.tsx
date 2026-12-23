import {useState} from "react";
import {useMutation, useQuery, useQueryClient} from "@tanstack/react-query";
import {toast} from "@/components/ui/toast.tsx";
import {apiErrorMessage} from "@/lib/api-error.ts";
import {useTranslation} from "react-i18next";
import {PencilSimpleIcon, TrashIcon} from "@phosphor-icons/react";
import {PlusIcon, SlidersHorizontalIcon} from "@/components/ui/line-icons.tsx";
import {Badge} from "@/components/ui/badge.tsx";
import {Button} from "@/components/ui/button.tsx";
import {Switch} from "@/components/ui/switch.tsx";
import {TableBody, TableCell, TableHead, TableHeader, TableRow} from "@/components/ui/table.tsx";
import {DataTable} from "@/components/shared/data-table.tsx";
import {Tabs, TabsContent, TabsList, TabsTrigger} from "@/components/ui/tabs.tsx";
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
import {
    createSettingOption,
    type CreateSettingOptionPayload,
    deleteSettingOption,
    getSettingOptions,
    updateSettingOption,
} from "../api/setting-options.api";
import type {SettingOption, SettingOptionType} from "../types/setting-option.types";
import {SettingOptionFormSheet} from "../components/setting-option-form-sheet";

const TYPES: SettingOptionType[] = ["CURRENCY", "LOCALE", "TIMEZONE"];

export function SettingOptionsPage() {
    const {t} = useTranslation("settingOptions");
    const [activeType, setActiveType] = useState<SettingOptionType>("CURRENCY");

    return (
        <div className="space-y-6">
            <h2 className="text-2xl font-bold tracking-tight">{t("page.heading")}</h2>

            <Tabs value={activeType} onValueChange={({value}) => setActiveType(value as SettingOptionType)}>
                <TabsList>
                    {TYPES.map((type) => (
                        <TabsTrigger key={type} value={type}>
                            {t(`types.${type}`)}
                        </TabsTrigger>
                    ))}
                </TabsList>

                {TYPES.map((type) => (
                    <TabsContent key={type} value={type}>
                        <OptionsPanel type={type} />
                    </TabsContent>
                ))}
            </Tabs>
        </div>
    );
}

type Pending = {action: "delete"; option: SettingOption} | null;

function OptionsPanel({type}: {type: SettingOptionType}) {
    const {t} = useTranslation("settingOptions");
    const {t: tCommon} = useTranslation("common");
    const queryClient = useQueryClient();
    const [formOpen, setFormOpen] = useState(false);
    const [editing, setEditing] = useState<SettingOption | null>(null);
    const [pending, setPending] = useState<Pending>(null);

    const optionsQuery = useQuery({
        queryKey: ["setting-options", type, {includeInactive: true}],
        queryFn: () => getSettingOptions({type, includeInactive: true}),
    });

    const refresh = () =>
        queryClient.invalidateQueries({queryKey: ["setting-options"]});

    const save = useMutation({
        mutationFn: (payload: CreateSettingOptionPayload) =>
            editing ? updateSettingOption(editing.id, {label: payload.label}) : createSettingOption(payload),
        onSuccess: () => {
            void refresh();
            setFormOpen(false);
            setEditing(null);
            toast.success({title: editing ? t("toasts.updateSuccess") : t("toasts.createSuccess")});
        },
        onError: (error) =>
            toast.error({
                title: editing ? t("toasts.updateError") : t("toasts.createError"),
                description: apiErrorMessage(error),
            }),
    });

    const toggleActive = useMutation({
        mutationFn: (option: SettingOption) => updateSettingOption(option.id, {isActive: !option.isActive}),
        onSuccess: () => void refresh(),
        onError: (error) => toast.error({title: t("toasts.updateError"), description: apiErrorMessage(error)}),
    });

    const remove = useMutation({
        mutationFn: (option: SettingOption) => deleteSettingOption(option.id),
        onSuccess: () => {
            void refresh();
            setPending(null);
            toast.success({title: t("toasts.deleteSuccess")});
        },
        onError: (error) => {
            setPending(null);
            // SA-4: e.g. "in use by a company — deactivate it instead".
            toast.error({title: t("toasts.deleteError"), description: apiErrorMessage(error)});
        },
    });

    const items = optionsQuery.data ?? [];

    const statusControl = (option: SettingOption) => (
        <div className="flex items-center gap-2">
            <Switch
                checked={option.isActive}
                onCheckedChange={() => toggleActive.mutate(option)}
                aria-label={
                    option.isActive
                        ? t("page.rowActions.deactivate", {code: option.code})
                        : t("page.rowActions.activate", {code: option.code})
                }
            />
            <Badge variant="secondary" className={option.isActive ? "bg-emerald-500" : "bg-gray-400"}>
                {option.isActive ? t("status.active") : t("status.inactive")}
            </Badge>
        </div>
    );

    const rowActions = (option: SettingOption) => (
        <div className="flex justify-end gap-1">
            <Button
                size="icon-sm"
                variant="ghost"
                aria-label={t("page.rowActions.edit", {code: option.code})}
                onClick={() => {
                    setEditing(option);
                    setFormOpen(true);
                }}
            >
                <PencilSimpleIcon className="size-3.5" />
            </Button>
            <Button
                size="icon-sm"
                variant="ghost"
                aria-label={t("page.rowActions.delete", {code: option.code})}
                onClick={() => setPending({action: "delete", option})}
            >
                <TrashIcon className="text-destructive size-3.5" />
            </Button>
        </div>
    );

    return (
        <div className="space-y-4">
            <div className="flex justify-end">
                <Button
                    onClick={() => {
                        setEditing(null);
                        setFormOpen(true);
                    }}
                >
                    <PlusIcon className="size-4" />
                    {t("page.newOption")}
                </Button>
            </div>

            <DataTable
                isLoading={optionsQuery.isLoading}
                isEmpty={items.length === 0}
                emptyIcon={<SlidersHorizontalIcon />}
                emptyTitle={t("page.empty.title")}
                emptyDescription={t("page.empty.description")}
                // On phones a card per option, so the switch and actions stay in reach.
                cards={items.map((option) => (
                    <div key={option.id} className={`space-y-3 rounded-lg border border-secondary p-4 ${option.isActive ? "" : "opacity-60"}`}>
                        <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                                <p className="truncate font-medium">{option.label}</p>
                                <p className="font-mono text-xs text-muted-foreground">{option.code}</p>
                            </div>
                            {rowActions(option)}
                        </div>
                        {statusControl(option)}
                    </div>
                ))}
            >
                <TableHeader>
                    <TableRow>
                        <TableHead>{t("page.table.headers.code")}</TableHead>
                        <TableHead>{t("page.table.headers.label")}</TableHead>
                        <TableHead>{t("page.table.headers.status")}</TableHead>
                        <TableHead className="w-0" />
                    </TableRow>
                </TableHeader>
                <TableBody>
                    {items.map((option) => (
                        <TableRow key={option.id} className={option.isActive ? undefined : "opacity-60"}>
                            <TableCell className="font-mono text-sm">{option.code}</TableCell>
                            <TableCell>{option.label}</TableCell>
                            <TableCell>{statusControl(option)}</TableCell>
                            <TableCell>{rowActions(option)}</TableCell>
                        </TableRow>
                    ))}
                </TableBody>
            </DataTable>

            <SettingOptionFormSheet
                open={formOpen}
                type={type}
                option={editing}
                isSubmitting={save.isPending}
                onOpenChange={(open) => {
                    setFormOpen(open);
                    if (!open) setEditing(null);
                }}
                onSubmit={(payload) => save.mutate(payload)}
            />

            <AlertDialog open={pending !== null} onOpenChange={({open}) => !open && setPending(null)}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>{t("confirmDialog.delete.title")}</AlertDialogTitle>
                        <AlertDialogDescription>
                            {pending ? (
                                <>
                                    <span className="font-medium">{pending.option.code}</span> —{" "}
                                    {t("confirmDialog.delete.body")}
                                </>
                            ) : null}
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel disabled={remove.isPending}>{tCommon("actions.cancel")}</AlertDialogCancel>
                        <AlertDialogAction
                            disabled={remove.isPending}
                            onClick={() => pending && remove.mutate(pending.option)}
                        >
                            {remove.isPending ? t("confirmDialog.working") : t("confirmDialog.delete.confirm")}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </div>
    );
}
