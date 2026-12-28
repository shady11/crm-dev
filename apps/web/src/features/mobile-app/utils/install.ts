/** Chrome's and Edge's own install dialog; TypeScript doesn't know the event. */
type InstallPromptEvent = Event & {
    prompt: () => Promise<void>;
    userChoice: Promise<{outcome: "accepted" | "dismissed"}>;
};

let prompt: InstallPromptEvent | null = null;
const listeners = new Set<() => void>();

function setPrompt(next: InstallPromptEvent | null) {
    prompt = next;
    listeners.forEach((listener) => listener());
}

export function listenForInstallPrompt() {
    window.addEventListener("beforeinstallprompt", (event) => {
        // Offered on the profile page instead of the browser's own banner.
        event.preventDefault();
        setPrompt(event as InstallPromptEvent);
    });
    window.addEventListener("appinstalled", () => setPrompt(null));
}

export const installPrompt = {
    subscribe(listener: () => void) {
        listeners.add(listener);
        return () => void listeners.delete(listener);
    },
    isReady: () => prompt !== null,
    async show() {
        const current = prompt;
        if (!current) return;
        await current.prompt();
        await current.userChoice;
        // Each event can be used once; the browser sends another if refused.
        setPrompt(null);
    },
};

/** Opened from its home-screen icon rather than in a browser tab. */
export function isInstalledApp() {
    return window.matchMedia("(display-mode: standalone)").matches
        || (navigator as Navigator & {standalone?: boolean}).standalone === true;
}

export function isAppleMobile() {
    // An iPad says it is a Mac, but no Mac has a touch screen.
    return /iPhone|iPad|iPod/.test(navigator.userAgent)
        || (navigator.userAgent.includes("Macintosh") && navigator.maxTouchPoints > 1);
}
