import {SpinnerIcon} from "@/components/ui/line-icons.tsx";

export function LoadingScreen() {
    return (
        <div className="flex min-h-svh items-center justify-center">
            <div className="text-sm text-muted-foreground">
                <SpinnerIcon size={32} className="animate-spin animate-duration-1000"/>
            </div>
        </div>
    );
}