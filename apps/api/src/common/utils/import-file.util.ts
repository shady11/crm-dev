import { BadRequestException } from '@nestjs/common';
import {
  Cell,
  isXlsx,
  parseCsv,
  readXlsxRows,
  UnreadableSpreadsheetError,
} from './spreadsheet.util';

/**
 * The rows of an uploaded .xlsx or .csv. An .xlsx is a zip ("PK…") and
 * carries its own encoding; anything else is CSV text, decoded as UTF-8
 * when it is valid and otherwise as Windows-1251, what Excel in Russian
 * saves "CSV" as.
 */
export async function readImportRows(buffer: Buffer): Promise<Cell[][]> {
  if (isXlsx(buffer)) {
    try {
      return await readXlsxRows(buffer);
    } catch (error) {
      if (error instanceof UnreadableSpreadsheetError) {
        throw new BadRequestException(
          'The file is not a readable .xlsx or .csv spreadsheet',
        );
      }
      throw error;
    }
  }
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  } catch {
    text = new TextDecoder('windows-1251').decode(buffer);
  }
  return parseCsv(text);
}

/** A header cell as it is matched against column aliases. */
export function normalizeImportHeader(header: Cell): string {
  const text =
    typeof header === 'string' || typeof header === 'number'
      ? String(header)
      : '';
  const trimmed = text.trim().toLowerCase().replace(/ё/g, 'е');
  if (trimmed === '№' || trimmed === '#') return '№';
  return trimmed
    .replace(/\(.*?\)/g, ' ')
    .replace(/,.*$/, ' ')
    .replace(/[*:.]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Rows of the file as objects keyed by field, each column matched to a
 * field through its aliases. Columns nobody knows are left out; `missing`
 * lists the required fields no column matched, and `found` the headers.
 */
export function mapImportColumns<F extends string>(
  rows: Cell[][],
  aliases: Record<F, readonly string[]>,
  required: readonly F[],
): {
  rows: Partial<Record<F, Cell>>[];
  missing: F[];
  found: string[];
} {
  const [header = [], ...body] = rows;
  const fields = Object.keys(aliases) as F[];
  const columns = header.map((cell) => {
    const key = normalizeImportHeader(cell);
    return key ? fields.find((f) => aliases[f].includes(key)) : undefined;
  });
  const present = new Set(columns.filter(Boolean));
  return {
    rows: body
      .filter((cells) =>
        cells.some((c) => c !== null && String(c).trim() !== ''),
      )
      .map((cells) => {
        const row: Partial<Record<F, Cell>> = {};
        columns.forEach((field, index) => {
          if (field && row[field] === undefined)
            row[field] = cells[index] ?? null;
        });
        return row;
      }),
    missing: required.filter((f) => !present.has(f)),
    found: header
      .map((c) => (typeof c === 'string' ? c.trim() : ''))
      .filter(Boolean),
  };
}

/** A cell as trimmed text; '' when empty. */
export function cellText(cell: Cell | undefined): string {
  if (cell === null || cell === undefined) return '';
  return String(cell).trim();
}

/**
 * A calendar day from a cell: an .xlsx date arrives as YYYY-MM-DD, people
 * type 05.10.2026 or 5/10/2026 (day first). Null when it isn't a real day.
 */
export function cellDay(cell: Cell | undefined): string | null {
  const text = cellText(cell);
  if (!text) return null;
  let y: number, m: number, d: number;
  let match = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(text);
  if (match) {
    [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])];
  } else {
    match = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/.exec(text);
    if (!match) return null;
    [d, m, y] = [Number(match[1]), Number(match[2]), Number(match[3])];
  }
  const date = new Date(Date.UTC(y, m - 1, d));
  if (
    date.getUTCFullYear() !== y ||
    date.getUTCMonth() !== m - 1 ||
    date.getUTCDate() !== d
  ) {
    return null;
  }
  return date.toISOString().slice(0, 10);
}

/** A number from a cell, taking "5 200 000" and "45,5"; null when it isn't one. */
export function cellNumber(cell: Cell | undefined): number | null {
  if (typeof cell === 'number') return Number.isFinite(cell) ? cell : null;
  const text = cellText(cell).replace(/\s/g, '').replace(',', '.');
  if (!text || !/^-?\d+(\.\d+)?$/.test(text)) return null;
  return Number(text);
}
