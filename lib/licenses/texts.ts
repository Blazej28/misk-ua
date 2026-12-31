import { APP_LOCALE, APP_TIME_ZONE } from '@/lib/country'
import type { LicenseStatus, LicenseType } from './core'

/**
 * Licencje firmy – teksty i słowa wersji PL. Kod (lib/licenses/core.ts, store.ts, components/licenses/*) jest wspólny dla PL, SK i UA.
 */
export const LICENSE_COUNTRY = { locale: 'uk-UA', timeZone: APP_TIME_ZONE } as const

export const LT = {
  tab: 'Ліцензії',
  /** Rodzaj dokumentu w „Dodaj dokument” i „Zmień rodzaj”. */
  docKind: 'Ліцензія, дозвіл',
  /** Kolumna „Kategoria” w Moich dokumentach. */
  categoryLabel: 'Ліцензія',
  title: 'Ліцензії',
  intro:
    'Ліцензії, дозволи, сертифікати та права фірми в одному місці. MiSKA нагадає за 60, 30 і 7 днів до закінчення строку дії.',
  add: 'Додати ліцензію',
  edit: 'Редагувати ліцензію',
  empty: 'Ще немає ліцензій. Додайте файл або впишіть дані ліцензії.',
  search: 'Пошук: назва, номер, видавець',
  file: 'Файл ліцензії (PDF або фото)',
  fileHint: 'MiSKA прочитає з файлу номер, видавця і дати – вписані поля мають перевагу.',
  fileCurrent: 'Поточний файл',
  fileReplace: 'Завантажити новий файл (напр. після продовження)',
  openFile: 'Відкрити файл',
  inDocuments: 'Файл є також у Моїх документах (вид „Ліцензія”).',
  name: 'Назва',
  namePlaceholder: 'напр. Ліцензія на перевезення вантажів автомобільним транспортом',
  type: 'Вид',
  number: 'Номер',
  issuer: 'Видавець',
  issuerPlaceholder: 'напр. Укртрансбезпека, ДПС, Microsoft',
  validFrom: 'Діє з',
  validUntil: 'Діє до',
  validUntilHint: 'Порожньо = безстрокова',
  notes: 'Примітки',
  notesPlaceholder: 'напр. кількість ліцензійних карток, транспорт, кількість робочих місць',
  save: 'Зберегти',
  cancel: 'Скасувати',
  delete: 'Видалити ліцензію',
  deleteConfirm: 'Видалити цю ліцензію? Файл залишиться в Моїх документах.',
  deleted: 'Ліцензію видалено',
  saved: 'Ліцензію збережено',
  savedReminders: 'Збережено. MiSKA нагадає перед закінченням строку дії.',
  reading: 'MiSKA читає ліцензію…',
  until: (date: string) => `до ${date}`,
  from: (date: string) => `з ${date}`,
  noNumber: 'без номера',
  daysLeft: (n: number) =>
    n === 0 ? 'закінчується сьогодні' : n === 1 ? 'закінчується завтра' : `залишилось днів: ${n}`,
  expiredAgo: (n: number) => (n === 1 ? 'закінчилась учора' : `закінчилась днів тому: ${n}`),
  status: {
    valid: 'Діє',
    expiring: 'Скоро закінчується',
    expired: 'Закінчилась',
    indefinite: 'Безстрокова',
  } satisfies Record<LicenseStatus, string>,
  types: {
    transport: 'Ліцензія на перевезення',
    software: 'Ліцензія на програмне забезпечення',
    concession: 'Концесія',
    permit: 'Дозвіл',
    certificate: 'Сертифікат / право',
    other: 'Інша ліцензія',
  } satisfies Record<LicenseType, string>,
  docsTitle: 'Файли для доповнення',
  docsHint: 'Ці документи мають вид „Ліцензія”, але без даних. MiSKA прочитає номер, видавця і дати.',
  docsFill: 'Доповнити (MiSKA)',
  counts: (all: number, soon: number) =>
    soon ? `Ліцензій: ${all}, з них ${soon} до продовження протягом 60 днів` : `Ліцензій: ${all}`,
  errName: 'Впишіть назву ліцензії.',
  errDates: 'Неправильна дата.',
  errOrder: 'Дата „Діє до” раніше за дату „Діє з”.',
  errLoad: 'Не вдалося завантажити ліцензії',
  errSave: 'Не вдалося зберегти ліцензію',
  noAccess: 'Немає доступу до ліцензій цієї фірми',
  preview: 'Перегляд – без змін',
  badId: 'Неправильний ідентифікатор',
  notFound: 'Такої ліцензії немає',
  docNotFound: 'Такого документа в цій фірмі немає',
  downloadFailed: 'Не вдалося завантажити файл',
  /** Nazwa, gdy AI nie odczytało nazwy, a plik nic nie mówi. */
  fallbackName: (type: LicenseType) => LT.types[type],
  /** Przypomnienie MiSKI (dzwonek / WhatsApp). */
  reminder: (name: string, number: string | null, date: string, days: number) =>
    `Через ${days} дн. (${date}) закінчується строк дії: ${name}${number ? ` № ${number}` : ''}. Подбайте про продовження – деталі в Мої документи → Ліцензії.`,
  /** Komunikat po zapisie dokumentu z rodzajem „Licencja”. */
  createdFromDoc: (name: string, until: string | null) =>
    `Додано до Ліцензій: ${name}${until ? `, діє до ${until}` : ''}.`,
  linkedToExisting: (name: string) => `Новий файл додано до ліцензії: ${name}.`,
  /** Hint dla AI przy odczycie („Co z tym zrobić?” → Licencje). */
  aiHint: 'ліцензія, дозвіл або сертифікат фірми',
} as const

/**
 * Słowa (małe litery, bez polskich znaków) do rozpoznania licencji po nazwie pliku / opisie
 * i do odgadnięcia rodzaju licencji z nazwy i wydawcy.
 */
export const LICENSE_WORDS: { keywords: string[]; types: Record<LicenseType, string[]> } = {
  keywords: ['ліценз', 'лиценз', 'licenc', 'licens', 'дозвіл на', 'концесі'],
  types: {
    transport: ['перевез', 'транспорт', 'укртрансбезпек', 'вантаж', 'пасажир'],
    software: [
      'програмн',
      'software',
      'microsoft',
      'windows',
      'office',
      'autocad',
      'autodesk',
      'adobe',
      'medoc',
      'м.е.док',
    ],
    concession: ['концесі'],
    permit: ['дозвіл', 'алкогол', 'тютюн', 'відход', 'пальн'],
    certificate: ['сертифікат', 'свідоцтв', 'атестат', 'iso'],
    other: [],
  },
}
