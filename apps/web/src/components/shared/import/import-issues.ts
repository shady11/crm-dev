import type {TFunction} from "i18next";

type IssueCode = {code: string; params?: Record<string, string | number>};
export type ImportIssue = {row: number; codes: IssueCode[]};

/** One line of the table under the summary: a row of the file and what is wrong with it, or worth knowing. */
export type ImportIssueLine = {row: number; text: string; tone: "error" | "warning"};

/** Each issue code of a row as text, from `import.errors.*` or `import.warnings.*`. */
export function issueLines(issues: ImportIssue[], tone: ImportIssueLine["tone"], t: TFunction): ImportIssueLine[] {
    const group = tone === "error" ? "errors" : "warnings";
    return issues.map((issue) => ({
        row: issue.row,
        tone,
        text: issue.codes.map((c) => t(`import.${group}.${c.code}`, c.params ?? {})).join(" "),
    }));
}
