export type ClientImportField =
  | 'fullName'
  | 'phone'
  | 'whatsapp'
  | 'email'
  | 'passport'
  | 'pin'
  | 'birthDate'
  | 'address'
  | 'notes';

export const CLIENT_IMPORT_REQUIRED: readonly ClientImportField[] = [
  'fullName',
  'phone',
];

// Matched after normalizeImportHeader(); a sales team's own list is as
// likely in Russian or Kyrgyz as in English.
export const CLIENT_IMPORT_ALIASES: Record<
  ClientImportField,
  readonly string[]
> = {
  fullName: [
    'full name',
    'fullname',
    'name',
    'client',
    'фио',
    'ф и о',
    'имя',
    'клиент',
    'покупатель',
    'аты-жөнү',
    'аты жөнү',
    'толук аты',
    'кардар',
  ],
  phone: [
    'phone',
    'phone number',
    'mobile',
    'телефон',
    'тел',
    'номер телефона',
    'мобильный',
    'телефон номери',
  ],
  whatsapp: ['whatsapp', 'ватсап', 'вотсап', 'whats app'],
  email: ['email', 'e-mail', 'mail', 'почта', 'эл почта', 'электронная почта'],
  passport: [
    'passport',
    'passport number',
    'паспорт',
    'номер паспорта',
    'паспорт номери',
  ],
  pin: ['pin', 'пин', 'инн', 'персональный номер', 'жеке номер', 'жсн'],
  birthDate: [
    'birth date',
    'date of birth',
    'birthday',
    'дата рождения',
    'туулган күнү',
    'туулган датасы',
  ],
  address: ['address', 'адрес', 'дарек'],
  notes: [
    'notes',
    'note',
    'comment',
    'комментарий',
    'примечание',
    'заметки',
    'эскертүү',
  ],
};

export const CLIENT_SAMPLE_HEADERS: Record<
  'en' | 'ru' | 'ky',
  Record<ClientImportField, string>
> = {
  en: {
    fullName: 'Full name',
    phone: 'Phone',
    whatsapp: 'WhatsApp',
    email: 'Email',
    passport: 'Passport',
    pin: 'PIN',
    birthDate: 'Date of birth',
    address: 'Address',
    notes: 'Notes',
  },
  ru: {
    fullName: 'ФИО',
    phone: 'Телефон',
    whatsapp: 'WhatsApp',
    email: 'Email',
    passport: 'Паспорт',
    pin: 'ПИН',
    birthDate: 'Дата рождения',
    address: 'Адрес',
    notes: 'Примечание',
  },
  ky: {
    fullName: 'Аты-жөнү',
    phone: 'Телефон',
    whatsapp: 'WhatsApp',
    email: 'Email',
    passport: 'Паспорт',
    pin: 'ПИН',
    birthDate: 'Туулган күнү',
    address: 'Дарек',
    notes: 'Эскертүү',
  },
};
