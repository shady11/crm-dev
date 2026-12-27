import type {ReactNode} from "react";
import {useTranslation} from "react-i18next";
import {Button} from "@/components/ui/button.tsx";
import {XIcon} from "@/components/ui/line-icons.tsx";
import {Drawer, DrawerBody, DrawerClose, DrawerContent, DrawerFooter, DrawerHeader, DrawerTitle} from "@/components/ui/drawer.tsx";
import {Sheet, SheetBody, SheetContent, SheetFooter, SheetHeader, SheetTitle} from "@/components/ui/sheet.tsx";
import {useIsMobile} from "@/hooks/use-is-mobile";

interface DetailsPanelProps {
    open: boolean;
    onOpenChange(open: boolean): void;
    title: ReactNode;
    footer: ReactNode;
    children: ReactNode;
}

/**
 * Read-only details of one record: a panel on the right on wide screens, a
 * bottom sheet on phones that a swipe down closes. Forms don't belong here,
 * because a swipe would lose what was typed.
 */
export function DetailsPanel({open, onOpenChange, title, footer, children}: DetailsPanelProps) {
    const {t} = useTranslation("common");
    const isMobile = useIsMobile();

    if (isMobile) {
        return (
            <Drawer open={open} onOpenChange={({open: isOpen}) => onOpenChange(isOpen)}>
                {/* A fixed height, so the sheet doesn't jump between short and long tabs. */}
                <DrawerContent className="data-[swipe-direction=down]:h-[92svh]">
                    <DrawerHeader className="flex-row items-center justify-between">
                        <DrawerTitle className="min-w-0 text-start font-heading font-medium wrap-break-word">{title}</DrawerTitle>
                        <DrawerClose asChild>
                            <Button variant="ghost" size="icon-md" className="-me-2 text-muted-foreground" aria-label={t("actions.close")}>
                                <XIcon />
                            </Button>
                        </DrawerClose>
                    </DrawerHeader>
                    <DrawerBody scrollFade className="text-start">
                        <div className="py-3">{children}</div>
                    </DrawerBody>
                    <DrawerFooter className="flex-row justify-between">{footer}</DrawerFooter>
                </DrawerContent>
            </Drawer>
        );
    }

    return (
        <Sheet open={open} onOpenChange={({open: isOpen}) => onOpenChange(isOpen)}>
            <SheetContent className="sm:max-w-lg" variant="inset">
                <SheetHeader>
                    <SheetTitle>{title}</SheetTitle>
                </SheetHeader>
                <SheetBody scrollFade>
                    <div className="py-4">{children}</div>
                </SheetBody>
                <SheetFooter className="flex-row justify-between sm:justify-between">{footer}</SheetFooter>
            </SheetContent>
        </Sheet>
    );
}
