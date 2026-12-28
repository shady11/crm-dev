import {describe, expect, it} from "vitest";
import {describePush, type PushPayload} from "./push-notification";

const payload = (overrides: Partial<PushPayload>): PushPayload => ({
    id: "n1",
    title: "English title",
    message: null,
    templateKey: null,
    params: null,
    entityType: null,
    entityId: null,
    companyId: "c1",
    language: "ru",
    currency: "KGS",
    ...overrides,
});

describe("describePush", () => {
    it("writes the notification in the device's language and links to its record", () => {
        const received = {
            templateKey: "paymentReceived",
            params: {dealNumber: "D-0026", amount: 1250000, currency: "KGS"},
            entityType: "DEAL",
            entityId: "deal-1",
        } as const;
        expect(describePush(payload(received))).toEqual({
            title: "Получен платёж по сделке D-0026",
            body: "1,250,000 KGS",
            url: "/deals/deal-1",
        });
        expect(describePush(payload({...received, language: "en"})).title).toContain("D-0026");
        expect(describePush(payload({...received, language: "en"})).title).not.toMatch(/[а-я]/i);
    });

    it("fills in plurals, statuses and automatic task names", () => {
        expect(describePush(payload({
            templateKey: "paymentOverdue",
            params: {dealNumber: "D-1", days: 3},
        })).body).toBe("Просрочка 3 дня");
        expect(describePush(payload({
            templateKey: "dealStatusChanged",
            params: {dealNumber: "D-1", status: "CONTRACT_SIGNED"},
        })).title).toBe("Сделка D-1: Договор подписан");

        const task = describePush(payload({
            templateKey: "taskAssigned",
            params: {
                taskTitle: "Call Айбек",
                taskTemplateKey: "firstContactCall",
                taskTemplateParams: {name: "Айбек"},
            } as unknown as PushPayload["params"],
        }));
        expect(`${task.title} ${task.body}`).toContain("Позвонить: Айбек");
    });

    it("falls back to the stored text for a template it doesn't know", () => {
        expect(describePush(payload({templateKey: "fromTheFuture", message: "Details"}))).toEqual({
            title: "English title",
            body: "Details",
            url: "/",
        });
    });
});
