import { APP_LOCALE, APP_TIME_ZONE } from '@/lib/country'
import type { DeviceCategory, InspectionKind, InspectionStatus, SubjectKind } from './core'

/**
 * Badania i dozór sprzętu – teksty i słowa wersji PL. Kod (lib/equipment/core.ts, store.ts, components/equipment/*)
 * jest wspólny dla PL, SK i UA.
 */
export const EQUIPMENT_COUNTRY = { locale: 'uk-UA', timeZone: APP_TIME_ZONE } as const

/** Typowy okres między badaniami (miesiące) – podpowiedź terminu, gdy wpisano tylko datę ostatniego badania. */
export const TYPICAL_MONTHS: Partial<Record<InspectionKind, number>> = {
  technical: 12,
  udt_periodic: 12,
  tachograph: 24,
  electrical: 6,
  service: 12,
}

export const ET = {
  title: 'Огляди та випробування обладнання',
  menu: 'Огляди обладнання',
  intro:
    'Технічний контроль, огляди устаткування підвищеної небезпеки, перевірка тахографа, вимірювання ізоляції та сервісні огляди авто, машин і інструменту в одному місці. MiSKA нагадає за 30, 14 і 7 днів до терміну.',
  cardTitle: 'Огляди та випробування',
  cardHint: 'Терміни оглядів цього обладнання. MiSKA нагадає за 30, 14 і 7 днів.',
  add: 'Додати огляд',
  edit: 'Змінити огляд',
  empty: 'Оглядів ще немає. Додайте перший – наприклад, технічний огляд навантажувача або перевірку тахографа.',
  emptySubject: 'Для цього обладнання оглядів немає.',
  search: 'Пошук: обладнання, реєстраційний номер, хто перевіряв',
  subject: 'Обладнання',
  subjectPick: 'Виберіть обладнання',
  subjectOther: 'Інше обладнання (впишіть назву)',
  subjectName: 'Назва обладнання',
  subjectNamePlaceholder: 'напр. Навантажувач Toyota 8FBE15',
  subjectKinds: {
    vehicle: 'Транспортний засіб',
    tool: 'Інструмент / машина',
    lease: 'Лізинг',
    other: 'Інше обладнання',
  } satisfies Record<SubjectKind, string>,
  kind: 'Вид огляду',
  kinds: {
    technical: 'Обовʼязковий технічний контроль (ОТК)',
    udt_periodic: 'Технічний огляд устаткування підвищеної небезпеки (періодичний)',
    udt_adhoc: 'Позачерговий огляд / експертне обстеження',
    tachograph: 'Перевірка (калібрування) тахографа',
    electrical: 'Вимірювання опору ізоляції електроінструменту',
    service: 'Сервісний огляд / технічне обслуговування',
    other: 'Інший огляд',
  } satisfies Record<InspectionKind, string>,
  deviceCategory: 'Вид устаткування (для допуску оператора)',
  deviceCategories: {
    forklift: 'Навантажувач (автонавантажувач, електронавантажувач)',
    platform: 'Підйомник / колисковий підйомник',
    crane: 'Кран, кран-маніпулятор',
    hoist: 'Таль, лебідка, ліфт',
    pressure: 'Посудина під тиском / балони',
    other: 'Інше устаткування підвищеної небезпеки',
  } satisfies Record<DeviceCategory, string>,
  registryNumber: 'Реєстраційний / заводський номер',
  inspector: 'Хто перевіряв',
  inspectorPlaceholder: 'напр. експертна організація, сервісний центр МВС',
  lastDate: 'Дата огляду',
  dueDate: 'Наступний огляд до',
  dueHint:
    'Порожньо = програма підкаже термін за типовим інтервалом (напр. огляд щороку, тахограф раз на 2 роки, ізоляція раз на 6 місяців).',
  notes: 'Примітки',
  notesPlaceholder: 'напр. зауваження з акта, номер висновку',
  file: 'Акт / протокол (PDF або фото)',
  fileCurrent: 'Поточний файл',
  openFile: 'Відкрити файл',
  inDocuments: 'Файл також буде в «Моїх документах».',
  save: 'Зберегти',
  cancel: 'Скасувати',
  delete: 'Видалити огляд',
  deleteConfirm: 'Видалити цей огляд? Файл залишиться в «Моїх документах».',
  deleted: 'Огляд видалено',
  saved: 'Огляд збережено',
  savedReminders: 'Збережено. MiSKA нагадає перед терміном.',
  allSubjects: 'Усе обладнання',
  operators: 'Допущені оператори',
  operatorsNone:
    'Ніхто в картотеці не має чинного посвідчення чи наказу про допуск до цього устаткування. Додайте їх у Кадри → Документація з охорони праці.',
  operatorsHint: 'З картотеки працівників: посвідчення операторів і накази про допуск, чинні сьогодні.',
  until: (date: string) => `до ${date}`,
  lastOn: (date: string) => `огляд ${date}`,
  daysLeft: (n: number) => (n === 0 ? 'термін сьогодні' : n === 1 ? 'термін завтра' : `залишилось ${n} дн.`),
  overdue: (n: number) => `прострочено на ${n} дн.`,
  status: {
    valid: 'Чинний',
    expiring: 'Термін наближається',
    expired: 'Прострочено',
    none: 'Без терміну',
  } satisfies Record<InspectionStatus, string>,
  counts: (all: number, soon: number, late: number) =>
    [`Оглядів: ${all}`, soon ? `${soon} протягом 30 днів` : '', late ? `${late} прострочено` : '']
      .filter(Boolean)
      .join(', '),
  errSubject: 'Виберіть обладнання або впишіть його назву.',
  errDates: 'Неправильна дата.',
  errLoad: 'Не вдалося завантажити огляди',
  errSave: 'Не вдалося зберегти огляд',
  preview: 'Перегляд – без змін',
  badId: 'Неправильний ідентифікатор',
  notFound: 'Такого огляду немає',
  /** Przypomnienie MiSKI (dzwonek / e-mail / WhatsApp). */
  reminder: (kind: InspectionKind, subject: string, date: string, days: number) =>
    `Через ${days} дн. (${date}) спливає термін: ${ET.kinds[kind]} – ${subject}. Замовте огляд, а потім впишіть новий термін у Фірма → Огляди обладнання.`,
  /** Ostrzeżenie przy wydaniu narzędzia / maszyny z UDT osobie bez uprawnień. */
  noOperatorWarning: (person: string, device: string) =>
    `${person} не має в картотеці чинного посвідчення чи допуску до: ${device}. Перевірте допуск перед роботою.`,
} as const

/** Słowa (małe litery, bez polskich znaków) do rozpoznania rodzaju urządzenia i dopasowania uprawnień operatora. */
export const EQUIPMENT_WORDS: { categories: Record<DeviceCategory, string[]> } = {
  categories: {
    forklift: ['навантажувач', 'вилков', 'штабелер', 'телескопічн', 'погрузчик'],
    // bez samego „podnośnik” – „wózki jezdniowe podnośnikowe” to kategoria wózków
    platform: ['підйомник', 'колисков', 'автовишк', 'ножиц'],
    crane: ['кран', 'маніпулятор'],
    hoist: ['таль', 'талі', 'лебідк', 'ліфт', 'підіймач'],
    pressure: ['посудин', 'тиск', 'балон', 'котел', 'компресор'],
    other: [],
  },
}
