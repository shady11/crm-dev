import {describe, expect, it} from "vitest";
import type {Plan} from "../types/plan.types";
import {featuresToList} from "./plan-includes";

const plan = (name: string, features: string[], highlights: string[] = []) =>
    ({id: name, name, features, highlights}) as unknown as Plan;

const start = plan("Start", []);
const business = plan("Business", ["custom_roles", "excel_export"], ["Всё из Start"]);
const pro = plan("Pro", ["custom_roles", "multiple_branches", "excel_export"], ["Всё из Business"]);
const plans = [start, business, pro];

describe("featuresToList", () => {
    it("leaves out what the named plan already has", () => {
        expect(featuresToList(pro, plans)).toEqual(["multiple_branches"]);
        expect(featuresToList(business, plans)).toEqual(["custom_roles", "excel_export"]);
    });

    it("lists everything when the named plan isn't shown, or none is named", () => {
        expect(featuresToList(pro, [start, pro])).toHaveLength(3);
        expect(featuresToList({...pro, highlights: ["Персональный менеджер"]}, plans)).toHaveLength(3);
        expect(featuresToList(pro)).toHaveLength(3);
    });
});
