import {describe, expect, it} from "vitest";
import {decodeKey, sameKey} from "./push";

describe("push key", () => {
    it("reads base64url and recognises its own subscription", () => {
        const key = decodeKey("-_8B");
        expect([...key]).toEqual([251, 255, 1]);
        expect(sameKey(new Uint8Array([251, 255, 1]).buffer, key)).toBe(true);
        expect(sameKey(new Uint8Array([251, 255, 2]).buffer, key)).toBe(false);
        expect(sameKey(null, key)).toBe(false);
    });
});
