import { useState } from "react";
import { useParams } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {BuildingsIcon} from "@phosphor-icons/react";
import {PlusIcon} from "@/components/ui/line-icons.tsx";
import {Spinner} from "@/components/ui/spinner.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet.tsx";
import { type BlockPayload, createBlock } from "@/features/blocks/api/blocks.api";
import type {Block} from "@/features/blocks/types/block.types.ts";
import type {ProjectTree} from "@/features/projects/types/project.types.ts";
import {BlockItem} from "@/features/blocks/components/block-item.tsx";
import {BlockForm} from "@/features/blocks/components/block-form.tsx";
import {getProjectTree} from "@/features/projects/api/projects.api.ts";
import {ImportUnitsButton} from "@/features/units/components/import-units-button.tsx";
import {RepriceUnitsButton} from "@/features/units/components/reprice-units-button.tsx";
import {LayoutsButton} from "@/features/units/layouts/layouts-button.tsx";
import {Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle} from "@/components/ui/empty.tsx";
import {toast} from "@/components/ui/toast";
import {useTranslation} from "react-i18next";
import {useAuth} from "@/features/auth/hooks/use-auth.ts";
import {hasPermission} from "@/features/auth/access";

export function ProjectStructure() {
    const { t } = useTranslation("projects");
    const { user } = useAuth();
    // Creating a block requires inventory.manage (POST /projects/:id/blocks).
    const canCreateBlock = hasPermission(user, "inventory.manage");
    const { projectId } = useParams<{ projectId: string }>();
    const queryClient = useQueryClient();

    const [expandedBlocks, setExpandedBlocks] = useState<Set<string>>(new Set());
    const [open, setOpen] = useState(false);

    const treeQuery = useQuery({
        queryKey: ["project-tree", projectId],
        queryFn: () => getProjectTree(projectId!),
        enabled: !!projectId,
    });

    const createBlockMutation = useMutation({
        mutationFn: (payload: BlockPayload) =>
            createBlock(projectId!, payload),

        onSuccess: async (_, variables) => {
            await queryClient.invalidateQueries({
                queryKey: ["project-tree", projectId],
            });

            await queryClient.invalidateQueries({
                queryKey: ["project", projectId],
            });

            toast.success({
                title: t("toasts.createdTitle", { ns: "blocks" }),
                description: t("toasts.createdDescription", { ns: "blocks", name: variables.name }),
            });

            setOpen(false);
        },

        onError: () => {
            toast.error({
                title: t("structure.toastCreateErrorTitle"),
                description: t("common:errors.tryAgain"),
            });
        },
    });

    const toggleBlock = (blockId: string) => {
        const next = new Set(expandedBlocks);
        if (next.has(blockId)) {
            next.delete(blockId);
        } else {
            next.add(blockId);
        }
        setExpandedBlocks(next);
    };

    if (treeQuery.isLoading) {
        return (
            <div className="flex h-48 items-center justify-center">
                <Spinner className="size-6 text-muted-foreground" />
            </div>
        );
    }

    if (!treeQuery.data) {
        return <div className="p-6 text-center font-medium">{t("structure.notFound")}</div>;
    }

    const tree = treeQuery.data as ProjectTree;

    const nextBlockOrder =
        Math.max(
            0,
            ...(tree.blocks ?? []).map((b) => Number(b.order) || 0)
        ) + 1;

    return (
        <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                    <h2 className="text-base font-semibold">{t("structure.heading")}</h2>
                    <p className="text-sm text-muted-foreground">
                        {t("counts.blocksLabel")}: {tree.blocks.length}
                    </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    <LayoutsButton projectId={projectId!} />
                    <RepriceUnitsButton projectId={projectId!} blocks={tree.blocks} />
                    <ImportUnitsButton projectId={projectId!} />
                    {canCreateBlock && (
                        <Button onClick={() => setOpen(true)}>
                            <PlusIcon /> {t("actions.addBlock", { ns: "blocks" })}</Button>
                    )}
                </div>
            </div>

            <div className="space-y-3">
                {tree.blocks.length > 0 ? (
                    tree.blocks.map((block: Block) => (
                        <BlockItem
                            key={block.id}
                            block={block}
                            isExpanded={expandedBlocks.has(block.id)}
                            onToggle={() => toggleBlock(block.id)}
                        />
                    ))
                ) : (
                    <Empty>
                        <EmptyHeader>
                            <EmptyMedia variant="icon">
                                <BuildingsIcon/>
                            </EmptyMedia>
                            <EmptyTitle>{t("structure.emptyTitle")}</EmptyTitle>
                            <EmptyDescription>
                                {t("structure.emptyDescriptionPrefix")} <br/>
                                {t("structure.emptyDescriptionSuffix")}
                            </EmptyDescription>
                        </EmptyHeader>
                        <EmptyContent className="flex-row justify-center gap-2">
                            <Button size="sm" onClick={() => setOpen(true)}>
                                <PlusIcon className="size-3" /> {t("actions.addBlock", { ns: "blocks" })}</Button>
                        </EmptyContent>
                    </Empty>
                )}
            </div>

            <Sheet
                onOpenChange={({ open: isOpen }) => setOpen(isOpen)}
                open={open}
            >
                <SheetContent variant="inset" className="sm:max-w-md">
                    <SheetHeader>
                        <SheetTitle>{t("actions.createBlock", { ns: "blocks" })}</SheetTitle>
                    </SheetHeader>
                    <BlockForm
                        key={`block-new-${open ? "open" : "closed"}`}
                        defaultOrder={nextBlockOrder}
                        errorMessage={
                            createBlockMutation.isError
                                ? t("form.errorGeneric", { ns: "blocks" })
                                : undefined
                        }
                        isSubmitting={createBlockMutation.isPending}
                        submitLabel={t("actions.createBlock", { ns: "blocks" })}
                        onCancel={() => setOpen(false)}
                        onSubmit={(payload) => createBlockMutation.mutate(payload)}
                    />
                </SheetContent>
            </Sheet>
        </div>
    );
}