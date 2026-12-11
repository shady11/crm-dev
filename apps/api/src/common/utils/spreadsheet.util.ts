import * as ExcelJS from "exceljs";

/**
 * The one place this API reads and writes spreadsheets.
 *
 * It replaced SheetJS (`xlsx`), whose npm package stopped at 0.18.5 with
 * known prototype-pollution and ReDoS advisories on the read path — the path
 * that parses files people upload for unit import. ExcelJS reads .xlsx; CSV
 * is parsed here, since what Excel saves as "CSV" (semicolons in a Russian
 * locale, Windows-1251) needs handling no library guesses right anyway.
 */

export type Cell = string | number | boolean | null;

export interface SheetSpec {
    name: string;
    /** First row is the header. */
    rows: Cell[][];
    /** Column width in characters, applied to every column. */
    columnWidth?: number;
}

/**
 * Header row from the union of the objects' keys, in first-seen order, then
 * one row per object — the shape SheetJS's json_to_sheet produced, so the
 * exports keep their columns.
 */
export function objectsToRows(objects: Record<string, Cell>[]): Cell[][] {
    const headers: string[] = [];
    const seen = new Set<string>();
    for (const object of objects) {
        for (const key of Object.keys(object)) {
            if (!seen.has(key)) {
                seen.add(key);
                headers.push(key);
            }
        }
    }
    return [headers, ...objects.map((object) => headers.map((key) => object[key] ?? null))];
}

export async function writeXlsx(sheets: SheetSpec[]): Promise<Buffer> {
    const workbook = new ExcelJS.Workbook();
    for (const spec of sheets) {
        const sheet = workbook.addWorksheet(spec.name);
        for (const row of spec.rows) {
            sheet.addRow(row.map((cell) => (cell === null ? undefined : cell)));
        }
        if (spec.columnWidth) {
            const count = Math.max(0, ...spec.rows.map((row) => row.length));
            for (let i = 1; i <= count; i++) {
                sheet.getColumn(i).width = spec.columnWidth;
            }
        }
    }
    return Buffer.from(await workbook.xlsx.writeBuffer());
}

export class UnreadableSpreadsheetError extends Error {
    constructor(cause: unknown) {
        super(`Could not read the spreadsheet: ${cause instanceof Error ? cause.message : "unknown error"}`);
        this.name = "UnreadableSpreadsheetError";
    }
}

/** An .xlsx is a zip, which starts with "PK". */
export function isXlsx(buffer: Buffer): boolean {
    return buffer.length > 1 && buffer[0] === 0x50 && buffer[1] === 0x4b;
}

/**
 * Every worksheet of an .xlsx, in workbook order, as rows of plain values.
 * Rows with no value at all are left out.
 */
export async function readXlsxSheets(buffer: Buffer): Promise<{name: string; rows: Cell[][]}[]> {
    const workbook = new ExcelJS.Workbook();
    try {
        // ExcelJS's own Buffer type predates Node's generic Buffer<T>.
        await workbook.xlsx.load(buffer as unknown as ExcelJS.Buffer);
    } catch (error) {
        throw new UnreadableSpreadsheetError(error);
    }

    return workbook.worksheets.map((sheet) => {
        const rows: Cell[][] = [];
        sheet.eachRow({includeEmpty: false}, (row) => {
            const cells: Cell[] = [];
            for (let col = 1; col <= row.cellCount; col++) {
                cells.push(plainValue(row.getCell(col).value));
            }
            if (cells.some((cell) => cell !== null && cell !== "")) rows.push(cells);
        });
        return {name: sheet.name, rows};
    });
}

/** Rows of the first worksheet of an .xlsx. */
export async function readXlsxRows(buffer: Buffer): Promise<Cell[][]> {
    const [first] = await readXlsxSheets(buffer);
    return first?.rows ?? [];
}

/** The inverse of objectsToRows(): one object per row, keyed by the header. */
export function rowsToObjects(rows: Cell[][]): Record<string, Cell>[] {
    const [header = [], ...body] = rows;
    return body.map((cells) =>
        Object.fromEntries(header.map((key, index) => [String(key ?? ""), cells[index] ?? ""])),
    );
}

function plainValue(value: ExcelJS.CellValue): Cell {
    if (value === null || value === undefined) return null;
    if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return value;
    if (value instanceof Date) return value.toISOString().slice(0, 10);
    if ("richText" in value) return value.richText.map((part) => part.text).join("");
    if ("formula" in value || "sharedFormula" in value) {
        return plainValue((value as ExcelJS.CellFormulaValue).result);
    }
    if ("hyperlink" in value) return value.text;
    // Error cells (#N/A, #DIV/0!) carry no usable value.
    return null;
}

/**
 * CSV text into rows of strings. The separator is a leading "sep=X" line
 * when there is one (Excel writes it), otherwise whichever of comma,
 * semicolon and tab appears most in the first line outside quotes. Quoted
 * fields may contain separators, doubled quotes and line breaks. Blank lines
 * are left out.
 */
export function parseCsv(text: string): string[][] {
    let body = text.replace(/^\uFEFF/, "");
    let separator: string;

    const sepLine = /^sep=(.)\r?\n/i.exec(body);
    if (sepLine) {
        separator = sepLine[1];
        body = body.slice(sepLine[0].length);
    } else {
        separator = detectSeparator(body);
    }

    const rows: string[][] = [];
    let row: string[] = [];
    let field = "";
    let inQuotes = false;

    const endRow = () => {
        row.push(field);
        if (row.some((cell) => cell !== "")) rows.push(row);
        row = [];
        field = "";
    };

    for (let i = 0; i < body.length; i++) {
        const ch = body[i];
        if (inQuotes) {
            if (ch === '"') {
                if (body[i + 1] === '"') {
                    field += '"';
                    i++;
                } else {
                    inQuotes = false;
                }
            } else {
                field += ch;
            }
        } else if (ch === '"' && field === "") {
            inQuotes = true;
        } else if (ch === separator) {
            row.push(field);
            field = "";
        } else if (ch === "\r" || ch === "\n") {
            if (ch === "\r" && body[i + 1] === "\n") i++;
            endRow();
        } else {
            field += ch;
        }
    }
    if (field !== "" || row.length > 0) endRow();

    return rows;
}

function detectSeparator(text: string): string {
    const counts: Record<string, number> = {",": 0, ";": 0, "\t": 0};
    let inQuotes = false;
    for (const ch of text) {
        if (ch === '"') inQuotes = !inQuotes;
        else if (!inQuotes && (ch === "\n" || ch === "\r")) break;
        else if (!inQuotes && ch in counts) counts[ch]++;
    }
    return Object.entries(counts).reduce((best, entry) => (entry[1] > best[1] ? entry : best), [",", 0])[0];
}
