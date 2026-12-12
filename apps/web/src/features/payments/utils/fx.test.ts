import {describe, expect, it} from "vitest";
import {creditedAmount, quotedFromStored, rateLabel, rateQuote, receivedFor} from "./fx";

describe("fx", () => {
    it("quotes a KGS company's dollars as 1 USD = N KGS", () => {
        const q = rateQuote("KGS", "USD");
        expect(q).toEqual({base: "USD", quote: "KGS", baseIsReceived: true});
        expect(creditedAmount(100, 87.5, q)).toBe(8750);
        expect(receivedFor(8750, 87.5, q)).toBe(100);
        expect(quotedFromStored(100 / 8750, q)).toBe(87.5);
        expect(rateLabel(100 / 8750, "KGS", "USD")).toBe("1 USD = 87.5 KGS");
    });

    it("quotes a USD company's soms as 1 USD = N KGS too", () => {
        const q = rateQuote("USD", "KGS");
        expect(q).toEqual({base: "USD", quote: "KGS", baseIsReceived: false});
        expect(creditedAmount(437500, 87.5, q)).toBe(5000);
        expect(receivedFor(5000, 87.5, q)).toBe(437500);
        expect(rateLabel(87.5, "USD", "KGS")).toBe("1 USD = 87.5 KGS");
    });

    it("gives nothing for a missing amount or rate", () => {
        const q = rateQuote("USD", "EUR");
        expect(creditedAmount(0, 1.1, q)).toBe(0);
        expect(creditedAmount(100, 0, q)).toBe(0);
    });
});
