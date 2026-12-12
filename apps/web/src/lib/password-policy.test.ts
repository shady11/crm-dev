import {describe, expect, it} from "vitest";
import {isStrongPassword} from "./password-policy";

describe("isStrongPassword", () => {
    it("accepts 8+ characters with upper, lower and a digit", () => {
        expect(isStrongPassword("Password1")).toBe(true);
    });

    it.each([["Pass1"], ["password1"], ["PASSWORD1"], ["Password"]])("rejects %s", (value) => {
        expect(isStrongPassword(value)).toBe(false);
    });
});
