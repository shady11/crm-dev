import {Outlet, useNavigate, useParams} from "react-router-dom";
import {useMutation, useQuery, useQueryClient} from "@tanstack/react-query";
import {PROJECT_STATUS_BADGE_CLASSES, PROJECT_STATUS_LABEL_KEYS} from "@/features/projects/types/project.types.ts";
import {Badge} from "@/components/ui/badge.tsx";
import {Button} from "@/components/ui/button.tsx";
import {DetailPageHeader} from "@/components/shared/detail-page-header.tsx";
import {Menu, MenuContent, MenuItem, MenuTrigger} from "@/components/ui/menu.tsx";
import {PencilSimpleIcon, TrashIcon} from "@phosphor-icons/react";
import {DotsThreeVerticalIcon} from "@/components/ui/line-icons.tsx";
import {Spinner} from "@/components/ui/spinner.tsx";
import {useState} from "react";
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
import {ProjectForm} from "@/features/projects/components/project-form.tsx";
import {ProjectTabs} from "@/features/projects/components/project-tabs.tsx";
import {deleteProject, getProject, type ProjectPayload, updateProject} from "@/features/projects/api/projects.api.ts";
import {Sheet, SheetContent, SheetHeader, SheetTitle} from "@/components/ui/sheet.tsx";
import {toast} from "@/components/ui/toast.tsx";
import {planErrorMessage} from "@/lib/api-error.ts";
import {useTranslation} from "react-i18next";
import {useAuth} from "@/features/auth/hooks/use-auth.ts";
import {hasPermission} from "@/features/auth/access";

export function ProjectPage() {
    const { t } = useTranslation("projects");
    const { user } = useAuth();
    // Editing/deleting a project requires projects.edit/delete (PATCH/DELETE /projects/:id).
    const canManage = hasPermission(user, "projects.edit") && hasPermission(user, "projects.delete");

    const {projectId} = useParams();
    const navigate = useNavigate();
    const queryClient = useQueryClient();

    const [open, setOpen] = useState(false);
    const [deleteOpen, setDeleteOpen] = useState(false);

    const projectQuery = useQuery({
        queryKey: ["project", projectId],
        queryFn: () => getProject(projectId!),
        enabled: !!projectId,
    });

    const updateMutation = useMutation({
        mutationFn: (payload: ProjectPayload) => updateProject(projectId!, payload),
        onSuccess: async (_, variables) => {
            await queryClient.invalidateQueries({queryKey: ["projects"]});
            await queryClient.invalidateQueries({queryKey: ["project", projectId]});

            toast.success({
                title: t("page.toastUpdatedTitle"),
                description: t("page.toastUpdatedDescription", { name: variables.name }),
            });

            setOpen(false);
        },

        onError: (error) => {
            toast.error({
                title: t("page.toastUpdateErrorTitle"),
                description: planErrorMessage(error) ?? t("common:errors.tryAgain"),
            });
        },
    });

    const deleteMutation = useMutation({
        mutationFn: () => deleteProject(projectId!),
        onSuccess: async () => {
            await queryClient.invalidateQueries({queryKey: ["projects"]});
            navigate("/projects");
        },
    });

    if (projectQuery.isLoading) {
        return (
            <div className="flex h-48 items-center justify-center">
                <Spinner className="size-6 text-muted-foreground" />
            </div>
        );
    }

    if (!projectQuery.data) {
        return <div className="p-6 text-center font-medium">{t("page.notFound")}</div>;
    }

    const project = projectQuery.data;
    const isSubmitting = updateMutation.isPending;

    return (
        <div className="space-y-6">
            <DetailPageHeader
                backTo="/projects"
                title={project.name}
                meta={
                    <Badge variant="default" className={PROJECT_STATUS_BADGE_CLASSES[project.status]}>
                        {t(PROJECT_STATUS_LABEL_KEYS[project.status])}
                    </Badge>
                }
                actions={canManage ? (
                    <>
                        {/* From md up the actions as buttons; on phones behind one ⋮ menu. */}
                        <div className="hidden items-center gap-2 md:flex">
                            <Button onClick={() => setOpen(true)}>
                                <PencilSimpleIcon className="size-3"/> {t("common:actions.edit")}</Button>
                            <Button variant="destructive" onClick={() => setDeleteOpen(true)}>
                                <TrashIcon className="size-3"/> {t("common:actions.delete")}</Button>
                        </div>
                        <Menu positioning={{placement: "bottom-end"}}>
                            <MenuTrigger asChild>
                                <Button size="icon-sm" variant="outline" className="md:hidden" aria-label={t("common:actions.moreActions")}>
                                    <DotsThreeVerticalIcon className="size-4" />
                                </Button>
                            </MenuTrigger>
                            <MenuContent className="w-44">
                                <MenuItem value="edit" onClick={() => setOpen(true)}>
                                    <PencilSimpleIcon />
                                    {t("common:actions.edit")}
                                </MenuItem>
                                <MenuItem value="delete" variant="destructive" onClick={() => setDeleteOpen(true)}>
                                    <TrashIcon />
                                    {t("common:actions.delete")}
                                </MenuItem>
                            </MenuContent>
                        </Menu>
                    </>
                ) : null}
            />

            {canManage && (
                <AlertDialog open={deleteOpen} onOpenChange={({open}) => setDeleteOpen(open)}>
                    <AlertDialogContent>
                        <AlertDialogHeader>
                            <AlertDialogTitle>{t("card.deleteTitle")}</AlertDialogTitle>
                            <AlertDialogDescription>
                                {t("page.deleteDescription", { name: project.name })}
                            </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                            <AlertDialogCancel disabled={deleteMutation.isPending}>{t("common:actions.cancel")}</AlertDialogCancel>
                            <AlertDialogAction
                                variant="destructive"
                                disabled={deleteMutation.isPending}
                                onClick={() => deleteMutation.mutate()}
                            >
                                {deleteMutation.isPending ? t("common:actions.deleting") : t("common:actions.delete")}
                            </AlertDialogAction>
                        </AlertDialogFooter>
                    </AlertDialogContent>
                </AlertDialog>
            )}

            <ProjectTabs/>

            <Outlet/>

            <Sheet
                onOpenChange={({ open: isOpen }) => setOpen(isOpen)}
                open={open}
            >
                <SheetContent variant="inset" className="sm:max-w-md">
                    <SheetHeader>
                        <SheetTitle>{t("sheet.editTitle")}</SheetTitle>
                    </SheetHeader>
                    <ProjectForm
                        key={`edit-project-${project.id}-${open ? "open" : "closed"}`}
                        project={project}
                        errorMessage={
                            updateMutation.isError
                                ? t("form.errorGeneric")
                                : undefined
                        }
                        isSubmitting={isSubmitting}
                        submitLabel={t("common:actions.saveChanges")}
                        onCancel={() => setOpen(false)}
                        onSubmit={(payload) => updateMutation.mutate(payload)}
                    />
                </SheetContent>
            </Sheet>
        </div>
    );
}