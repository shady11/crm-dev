import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";

const refreshToken = vi.fn();
vi.mock("@/features/auth/api/auth.api", () => ({refreshToken: () => refreshToken()}));

import {authStorage} from "./auth-storage";
import {readTokenTimes, shouldRefresh, startTokenRefresh} from "./token-refresh";

/** An unsigned JWT with the given claims; only the payload is read here. */
function jwt(claims: Record<string, unknown>) {
    const encode = (value: object) => btoa(JSON.stringify(value)).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
    return `${encode({alg: "HS256"})}.${encode(claims)}.signature`;
}

const HOUR = 3600;
const now = () => Math.floor(Date.now() / 1000);

describe("readTokenTimes", () => {
    it("reads iat and exp", () => {
        expect(readTokenTimes(jwt({iat: 100, exp: 200}))).toEqual({iat: 100, exp: 200});
    });

    it("returns null for a malformed token or missing claims", () => {
        expect(readTokenTimes("not-a-jwt")).toBeNull();
        expect(readTokenTimes("a.%%%.c")).toBeNull();
        expect(readTokenTimes(jwt({iat: 100}))).toBeNull();
    });
});

describe("shouldRefresh", () => {
    const token = jwt({iat: 0, exp: 12 * HOUR});

    it("waits until half the lifetime has passed", () => {
        expect(shouldRefresh(token, 5 * HOUR * 1000)).toBe(false);
        expect(shouldRefresh(token, 7 * HOUR * 1000)).toBe(true);
    });

    it("never refreshes an expired token", () => {
        expect(shouldRefresh(token, 13 * HOUR * 1000)).toBe(false);
    });
});

describe("startTokenRefresh", () => {
    let stop: () => void = () => {};

    beforeEach(() => {
        localStorage.clear();
        sessionStorage.clear();
        refreshToken.mockReset();
    });

    afterEach(() => stop());

    it("swaps in a new token once the current one is past half its lifetime", async () => {
        const old = jwt({iat: now() - 7 * HOUR, exp: now() + 5 * HOUR});
        authStorage.setToken(old);
        refreshToken.mockResolvedValue({accessToken: "fresh"});

        stop = startTokenRefresh();

        await vi.waitFor(() => expect(authStorage.getToken()).toBe("fresh"));
        expect(refreshToken).toHaveBeenCalledTimes(1);
    });

    it("leaves a young token alone", async () => {
        authStorage.setToken(jwt({iat: now() - HOUR, exp: now() + 11 * HOUR}));

        stop = startTokenRefresh();
        await Promise.resolve();

        expect(refreshToken).not.toHaveBeenCalled();
    });

    it("never refreshes during a view-as (impersonation) session", async () => {
        authStorage.setToken(jwt({iat: now() - 7 * HOUR, exp: now() + 5 * HOUR}));
        authStorage.stashImpersonatorToken("super-admin-token");

        stop = startTokenRefresh();
        await Promise.resolve();

        expect(refreshToken).not.toHaveBeenCalled();
    });

    it("does not overwrite a token that changed while the request was out", async () => {
        authStorage.setToken(jwt({iat: now() - 7 * HOUR, exp: now() + 5 * HOUR}));
        let resolve: (value: {accessToken: string}) => void = () => {};
        refreshToken.mockReturnValue(new Promise((r) => (resolve = r)));

        stop = startTokenRefresh();
        authStorage.setToken("someone-else-signed-in");
        resolve({accessToken: "fresh"});
        await new Promise((r) => setTimeout(r, 0));

        expect(authStorage.getToken()).toBe("someone-else-signed-in");
    });

    it("keeps the old token when the refresh fails", async () => {
        const old = jwt({iat: now() - 7 * HOUR, exp: now() + 5 * HOUR});
        authStorage.setToken(old);
        refreshToken.mockRejectedValue(new Error("network"));

        stop = startTokenRefresh();
        await new Promise((r) => setTimeout(r, 0));

        expect(authStorage.getToken()).toBe(old);
    });
});
