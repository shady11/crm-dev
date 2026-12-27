import type {ComponentProps} from "react";
import {PlusIcon} from "@/components/ui/line-icons.tsx";
import {Button} from "@/components/ui/button.tsx";
import {cn} from "@/lib/utils";

type AddButtonProps = Omit<ComponentProps<typeof Button>, "children"> & {
    /** What it adds. On a phone only the plus is drawn, and this is its name. */
    label: string;
};

/** A page's "add" button: plus and label, or just the plus on a phone, where it shares a row with search. */
export function AddButton({label, className, ...props}: AddButtonProps) {
    return (
        <Button type="button" title={label} className={cn("max-sm:w-8 max-sm:shrink-0 max-sm:px-0", className)} {...props}>
            <PlusIcon className="size-4" />
            <span className="max-sm:sr-only">{label}</span>
        </Button>
    );
}
