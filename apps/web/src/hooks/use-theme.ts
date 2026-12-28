import { useEffect, useSyncExternalStore } from "react";

type Theme = "light" | "dark";

// One theme for the whole app: the header (desktop) and the user menu (phone)
// both switch it.
// --background of each theme, which the header has on a phone.
const STATUS_BAR: Record<Theme, string> = { light: "#ffffff", dark: "#1F212C" };

let current: Theme = localStorage.getItem("theme") === "dark" ? "dark" : "light";
const listeners = new Set<() => void>();

function setTheme(theme: Theme) {
    current = theme;
    localStorage.setItem("theme", theme);
    listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}

export function useTheme() {
    const theme = useSyncExternalStore(subscribe, () => current);

    useEffect(() => {
        document.documentElement.classList.toggle("dark", theme === "dark");
        document.querySelector('meta[name="theme-color"]')?.setAttribute("content", STATUS_BAR[theme]);
    }, [theme]);

    const toggleTheme = () => setTheme(theme === "dark" ? "light" : "dark");

    return { theme, toggleTheme };
}
