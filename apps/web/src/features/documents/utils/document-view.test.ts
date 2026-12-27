import {describe, expect, it} from "vitest";
import {documentView} from "./document-view.ts";

describe("documentView", () => {
    it("shows PDFs as pages and photos as pictures", () => {
        expect(documentView({mimeType: "application/pdf"})).toBe("pdf");
        expect(documentView({mimeType: "image/jpeg"})).toBe("image");
        expect(documentView({mimeType: "image/webp"})).toBe("image");
    });

    it("leaves Word files and anything unknown to be downloaded", () => {
        expect(documentView({mimeType: "application/msword"})).toBeNull();
        expect(documentView({mimeType: "image/svg+xml"})).toBeNull();
        expect(documentView({mimeType: ""})).toBeNull();
    });
});
