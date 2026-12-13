import {describe, expect, it} from "vitest";
import {coBuyersError, coBuyersPayload, equalShares, mainBuyerShare} from "./co-buyers";

const row = (share: string) => ({clientId: `c-${share}`, fullName: "X", share});

describe("co-buyers", () => {
    it("leaves the main buyer the rest of 100%", () => {
        expect(mainBuyerShare([row("30"), row("20,5")])).toBe(49.5);
        expect(mainBuyerShare([row("")])).toBeNull();
    });

    it("checks shares only in shared ownership", () => {
        expect(coBuyersError([row("")], false)).toBeNull();
        expect(coBuyersError([row("")], true)).toBe("shareInvalid");
        expect(coBuyersError([row("60"), row("40")], true)).toBe("sharesTooHigh");
        expect(coBuyersError([row("50")], true)).toBeNull();
    });

    it("sends shares only when shared", () => {
        expect(coBuyersPayload([row("33,33")], true)).toEqual({coBuyers: [{clientId: "c-33,33", sharePercent: 33.33}]});
        expect(coBuyersPayload([row("33")], false)).toEqual({coBuyers: [{clientId: "c-33", sharePercent: null}]});
    });

    it("splits equally to start", () => {
        expect(equalShares([row(""), row("")]).map((r) => r.share)).toEqual(["33.33", "33.33"]);
    });
});
