import {type ReactNode, useEffect, useRef} from "react";
import type {Icon as PhosphorIcon} from "@phosphor-icons/react";
import {Card} from "@/components/ui/card.tsx";
import {ScrollArea} from "@/components/ui/scroll-area.tsx";
import {cn} from "@/lib/utils";

export type SettingsSectionItem<T extends string> = {id: T; label: string; icon: PhosphorIcon};

type SettingsLayoutProps<T extends string> = {
    sections: SettingsSectionItem<T>[];
    activeSection: T;
    onSelect: (section: T) => void;
    children: ReactNode;
};

/** Section menu beside a content card — shared by the settings and profile pages. */
export function SettingsLayout<T extends string>({sections, activeSection, onSelect, children}: SettingsLayoutProps<T>) {
    const navRef = useRef<HTMLElement>(null);

    // On a phone the menu is a row that scrolls sideways; keep the open section in view.
    useEffect(() => {
        navRef.current?.querySelector<HTMLElement>("[aria-current=page]")?.scrollIntoView({block: "nearest", inline: "nearest"});
    }, [activeSection]);

    return (
        <div className="grid max-w-5xl items-start gap-6 md:grid-cols-[220px_1fr]">
            <Card className="min-w-0 p-2 py-2">
                <ScrollArea>
                    <nav ref={navRef} className="flex gap-1 md:flex-col">
                        {sections.map(({id, label, icon: Icon}) => (
                            <button
                                key={id}
                                type="button"
                                onClick={() => onSelect(id)}
                                aria-current={activeSection === id ? "page" : undefined}
                                className={cn(
                                    "flex shrink-0 items-center gap-2 rounded-[6px] px-3 py-2 text-left text-sm font-medium transition-colors",
                                    activeSection === id
                                        ? "seg-thumb font-semibold text-foreground [&>svg]:text-primary"
                                        : "text-muted-foreground hover:bg-accent hover:text-foreground",
                                )}
                            >
                                <Icon className="size-4" />
                                {label}
                            </button>
                        ))}
                    </nav>
                </ScrollArea>
            </Card>

            <Card className="min-w-0 px-6">{children}</Card>
        </div>
    );
}

export function SettingsSectionHeader({title, description}: {title: string; description?: string}) {
    return (
        <div className="border-b pb-4">
            <h3 className="text-base font-semibold">{title}</h3>
            {description && <p className="text-sm text-muted-foreground">{description}</p>}
        </div>
    );
}
