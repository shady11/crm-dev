import {
  cellDay,
  cellNumber,
  mapImportColumns,
  normalizeImportHeader,
} from './import-file.util';

describe('import-file util', () => {
  it('normalizes headers the way people write them', () => {
    expect(normalizeImportHeader(' Ф.И.О. ')).toBe('ф и о');
    expect(normalizeImportHeader('Телефон*')).toBe('телефон');
    expect(normalizeImportHeader('Цена (сом)')).toBe('цена');
    expect(normalizeImportHeader(null)).toBe('');
  });

  it('maps columns by alias, skips blank rows and names what is missing', () => {
    const result = mapImportColumns(
      [
        ['ФИО', 'Something else', 'тел'],
        ['A', 'x', '555'],
        ['', null, ''],
      ],
      { name: ['фио'], phone: ['тел'], email: ['email'] },
      ['name', 'phone', 'email'],
    );
    expect(result.rows).toEqual([{ name: 'A', phone: '555' }]);
    expect(result.missing).toEqual(['email']);
    expect(result.found).toEqual(['ФИО', 'Something else', 'тел']);
  });

  it('reads days day-first or ISO, and refuses impossible ones', () => {
    expect(cellDay('05.10.2026')).toBe('2026-10-05');
    expect(cellDay('5/1/2026')).toBe('2026-01-05');
    expect(cellDay('2026-10-05')).toBe('2026-10-05');
    expect(cellDay('31.02.2026')).toBeNull();
    expect(cellDay('soon')).toBeNull();
  });

  it('reads numbers with spaces and decimal commas', () => {
    expect(cellNumber('5 200 000')).toBe(5_200_000);
    expect(cellNumber('45,5')).toBe(45.5);
    expect(cellNumber(12)).toBe(12);
    expect(cellNumber('12k')).toBeNull();
  });
});
