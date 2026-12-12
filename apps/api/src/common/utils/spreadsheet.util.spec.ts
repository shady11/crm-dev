import {
  isXlsx,
  objectsToRows,
  parseCsv,
  readXlsxRows,
  readXlsxSheets,
  rowsToObjects,
  UnreadableSpreadsheetError,
  writeXlsx,
} from './spreadsheet.util';

describe('spreadsheet.util', () => {
  describe('parseCsv', () => {
    it('splits on commas and skips blank lines', () => {
      expect(parseCsv('a,b\n\n1,2\n')).toEqual([
        ['a', 'b'],
        ['1', '2'],
      ]);
    });

    it('picks semicolons when the first line has more of them, as Excel in Russian saves CSV', () => {
      expect(parseCsv('Блок;Цена\r\nА;5 200,5\r\n')).toEqual([
        ['Блок', 'Цена'],
        ['А', '5 200,5'],
      ]);
    });

    it('picks tabs', () => {
      expect(parseCsv('a\tb\n1\t2')).toEqual([
        ['a', 'b'],
        ['1', '2'],
      ]);
    });

    it('honours a leading sep= line', () => {
      expect(parseCsv('sep=;\na,b;c\n')).toEqual([['a,b', 'c']]);
    });

    it('keeps separators, doubled quotes and line breaks inside quoted fields', () => {
      expect(
        parseCsv('name,note\n"Doe, J","said ""hi""\nthen left"\n'),
      ).toEqual([
        ['name', 'note'],
        ['Doe, J', 'said "hi"\nthen left'],
      ]);
    });

    it('does not count separators inside quotes when choosing one', () => {
      expect(parseCsv('"a;b;c",d\n1,2')).toEqual([
        ['a;b;c', 'd'],
        ['1', '2'],
      ]);
    });

    it('drops a byte-order mark', () => {
      expect(parseCsv('﻿a,b')).toEqual([['a', 'b']]);
    });
  });

  describe('xlsx', () => {
    it('writes sheets that read back with names, types and order intact', async () => {
      const buffer = await writeXlsx([
        {
          name: 'Units',
          rows: objectsToRows([
            { Block: 'A', Area: 45.5 },
            { Block: 'B', Note: 'x' },
          ]),
          columnWidth: 14,
        },
        {
          name: 'Итоги',
          rows: [
            ['Item', 'Value'],
            ['Count', 2],
          ],
        },
      ]);

      expect(isXlsx(buffer)).toBe(true);
      const sheets = await readXlsxSheets(buffer);
      expect(sheets.map((sheet) => sheet.name)).toEqual(['Units', 'Итоги']);
      expect(rowsToObjects(sheets[0].rows)).toEqual([
        { Block: 'A', Area: 45.5, Note: '' },
        { Block: 'B', Area: '', Note: 'x' },
      ]);
      expect(await readXlsxRows(buffer)).toEqual(sheets[0].rows);
    });

    it('reports a zip that is not a workbook as unreadable', async () => {
      await expect(
        readXlsxRows(Buffer.from('PK\u0003\u0004 not really a zip')),
      ).rejects.toBeInstanceOf(UnreadableSpreadsheetError);
    });
  });
});
