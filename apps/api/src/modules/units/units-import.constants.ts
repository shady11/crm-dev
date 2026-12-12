import { BadRequestException } from '@nestjs/common';
import { memoryStorage } from 'multer';
import type { MulterOptions } from '@nestjs/platform-express/multer/interfaces/multer-options.interface';

const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10MB — a 200-unit shakhmatka is a few hundred KB.

const ALLOWED_EXTENSIONS = ['.csv', '.xlsx'];

// CSV mimetypes are inconsistent across browsers/OS (text/csv,
// application/vnd.ms-excel, application/csv, sometimes text/plain), so the
// filename extension is the only reliable check here — unlike
// documentMulterOptions, which can rely on a fixed, well-known mimetype list.
export const unitsImportMulterOptions: MulterOptions = {
  storage: memoryStorage(),
  limits: { fileSize: MAX_FILE_SIZE },
  fileFilter: (_req, file, callback) => {
    const name = file.originalname.toLowerCase();
    if (!ALLOWED_EXTENSIONS.some((ext) => name.endsWith(ext))) {
      return callback(
        new BadRequestException('Only .csv or .xlsx files are supported.'),
        false,
      );
    }
    callback(null, true);
  },
};

// Header aliases, matched after normalizeHeader(). Real-world spreadsheet
// exports spell these inconsistently, and a sales department's own
// shakhmatka is usually in Russian or Kyrgyz (CA-7), so each field accepts
// the common variants in all three languages.
export const UNIT_IMPORT_COLUMN_ALIASES = {
  block: ['block', 'блок', 'корпус'],
  entrance: ['entrance', 'section', 'подъезд', 'секция', 'кире бериш'],
  floor: ['floor', 'этаж', 'кабат'],
  number: [
    'number',
    'unit',
    'unit_number',
    'unitnumber',
    'unit number',
    '№',
    'номер',
    'номер квартиры',
    '№ квартиры',
    'квартира',
    'помещение',
    'бөлмө номери',
    'үй номери',
  ],
  area: ['area', 'площадь', 'общая площадь', 'аянт', 'аянты'],
  price: [
    'price',
    'base_price',
    'baseprice',
    'base price',
    'цена',
    'стоимость',
    'баа',
    'баасы',
  ],
  type: ['type', 'тип', 'түрү', 'түр'],
  rooms: [
    'rooms',
    'комнаты',
    'комнат',
    'кол-во комнат',
    'количество комнат',
    'бөлмөлөр',
    'бөлмө саны',
  ],
  // The unit card's details; all optional.
  layout: ['layout', 'планировка', 'тип планировки', 'план', 'пландоо'],
  finishing: ['finishing', 'finish', 'отделка', 'жасалгалоо', 'оңдоо'],
  views: ['view', 'views', 'вид', 'вид из окна', 'вид из окон', 'көрүнүш'],
  ceilingHeight: [
    'ceiling height',
    'ceiling',
    'высота потолков',
    'высота потолка',
    'потолки',
    'шыптын бийиктиги',
  ],
  balconyArea: [
    'balcony area',
    'balcony',
    'площадь балкона',
    'балкон',
    'лоджия',
    'балкондун аянты',
  ],
  cadastralNumber: [
    'cadastral number',
    'cadastral',
    'кадастровый номер',
    'кадастр',
    'кадастрдык номер',
  ],
} satisfies Record<string, string[]>;

export type UnitImportField = keyof typeof UNIT_IMPORT_COLUMN_ALIASES;

/** Optional columns, in the order the sample file shows them. */
export const OPTIONAL_IMPORT_FIELDS: UnitImportField[] = [
  'type',
  'rooms',
  'layout',
  'finishing',
  'views',
  'ceilingHeight',
  'balconyArea',
  'cadastralNumber',
];

/** Columns a row can't do without; the rest are optional. */
export const REQUIRED_IMPORT_FIELDS: UnitImportField[] = [
  'block',
  'entrance',
  'floor',
  'number',
  'area',
  'price',
];

/** The headers the sample file uses, per language. */
export const SAMPLE_HEADERS: Record<
  'en' | 'ru' | 'ky',
  Record<UnitImportField, string>
> = {
  en: {
    block: 'Block',
    entrance: 'Entrance',
    floor: 'Floor',
    number: 'Number',
    area: 'Area',
    price: 'Price',
    type: 'Type',
    rooms: 'Rooms',
    layout: 'Layout',
    finishing: 'Finishing',
    views: 'View',
    ceilingHeight: 'Ceiling height',
    balconyArea: 'Balcony area',
    cadastralNumber: 'Cadastral number',
  },
  ru: {
    block: 'Блок',
    entrance: 'Подъезд',
    floor: 'Этаж',
    number: 'Номер',
    area: 'Площадь',
    price: 'Цена',
    type: 'Тип',
    rooms: 'Комнаты',
    layout: 'Планировка',
    finishing: 'Отделка',
    views: 'Вид',
    ceilingHeight: 'Высота потолков',
    balconyArea: 'Площадь балкона',
    cadastralNumber: 'Кадастровый номер',
  },
  ky: {
    block: 'Блок',
    entrance: 'Кире бериш',
    floor: 'Кабат',
    number: 'Номер',
    area: 'Аянт',
    price: 'Баа',
    type: 'Түрү',
    rooms: 'Бөлмөлөр',
    layout: 'Пландоо',
    finishing: 'Жасалгалоо',
    views: 'Көрүнүш',
    ceilingHeight: 'Шыптын бийиктиги',
    balconyArea: 'Балкондун аянты',
    cadastralNumber: 'Кадастрдык номер',
  },
};

/** Unit type names a file may use instead of the codes. */
export const UNIT_TYPE_ALIASES: Record<string, string> = {
  apartment: 'APARTMENT',
  flat: 'APARTMENT',
  квартира: 'APARTMENT',
  батир: 'APARTMENT',
  'квартира-студия': 'APARTMENT',
  студия: 'APARTMENT',
  commercial: 'COMMERCIAL',
  коммерческое: 'COMMERCIAL',
  коммерция: 'COMMERCIAL',
  'коммерческое помещение': 'COMMERCIAL',
  коммерциялык: 'COMMERCIAL',
  parking: 'PARKING',
  парковка: 'PARKING',
  паркинг: 'PARKING',
  машиноместо: 'PARKING',
  'унаа токтоочу жай': 'PARKING',
  storage: 'STORAGE',
  кладовая: 'STORAGE',
  кладовка: 'STORAGE',
  кампа: 'STORAGE',
};

/**
 * "Площадь, м²", " ЦЕНА (сом) " and "Номер квартиры*" all name a known
 * column; units, notes and required-field stars are dropped before matching.
 */
export function normalizeHeader(header: string): string {
  const trimmed = header.trim().toLowerCase().replace(/ё/g, 'е');
  if (trimmed === '№' || trimmed === '#') return '№';
  return trimmed
    .replace(/\(.*?\)/g, ' ')
    .replace(/,.*$/, ' ')
    .replace(/[*:.]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Finishing names a file may use instead of the codes. */
export const UNIT_FINISHING_ALIASES: Record<string, string> = {
  rough: 'ROUGH',
  'shell and core': 'ROUGH',
  черновая: 'ROUGH',
  'без отделки': 'ROUGH',
  каркас: 'ROUGH',
  'white box': 'WHITE_BOX',
  whitebox: 'WHITE_BOX',
  white_box: 'WHITE_BOX',
  предчистовая: 'WHITE_BOX',
  псо: 'WHITE_BOX',
  'white-box': 'WHITE_BOX',
  'алдын ала жасалга': 'WHITE_BOX',
  finished: 'FINISHED',
  чистовая: 'FINISHED',
  'с ремонтом': 'FINISHED',
  'таза жасалга': 'FINISHED',
  furnished: 'FURNISHED',
  'под ключ': 'FURNISHED',
  'с мебелью': 'FURNISHED',
  'эмерек менен': 'FURNISHED',
};

/** View names a file may use; a cell can list several ("горы, парк"). */
export const UNIT_VIEW_ALIASES: Record<string, string> = {
  mountains: 'MOUNTAINS',
  mountain: 'MOUNTAINS',
  горы: 'MOUNTAINS',
  'на горы': 'MOUNTAINS',
  тоо: 'MOUNTAINS',
  тоолор: 'MOUNTAINS',
  city: 'CITY',
  город: 'CITY',
  'на город': 'CITY',
  шаар: 'CITY',
  park: 'PARK',
  парк: 'PARK',
  'на парк': 'PARK',
  'сейил бак': 'PARK',
  courtyard: 'COURTYARD',
  yard: 'COURTYARD',
  двор: 'COURTYARD',
  'во двор': 'COURTYARD',
  короо: 'COURTYARD',
  street: 'STREET',
  улица: 'STREET',
  'на улицу': 'STREET',
  көчө: 'STREET',
  water: 'WATER',
  вода: 'WATER',
  озеро: 'WATER',
  река: 'WATER',
  суу: 'WATER',
  көл: 'WATER',
};
