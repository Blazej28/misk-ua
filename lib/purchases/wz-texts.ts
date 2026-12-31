import { APP_LOCALE } from '@/lib/country'

/**
 * Teksty modułu „WZ od dostawców” (wersja PL). W wersjach SK i UA ten plik ma teksty w języku kraju,
 * reszta kodu jest wspólna.
 */
export const WZ_LOCALE = 'uk-UA'
export const WZ_CURRENCY = 'грн'
export const WZ_BASE_CURRENCY = 'UAH'

export const WZ_T = {
  // Menu i nagłówki
  menuTitle: 'Накладні від постачальників',
  pageTitle: 'Накладні від постачальників',
  pageDesc:
    'Додайте видаткову накладну від постачальника (фото, PDF або вручну) і призначте позиції проєктам. Коли надійде рахунок, у якому вказано номер цієї накладної, проєкти перейдуть на рахунок автоматично.',
  tabList: 'Список накладних',
  tabReport: 'Без проєкту за місяць',
  month: 'Місяць',
  allMonths: 'Усі',
  filterAll: 'Усі',
  filterOpen: 'Чекають на рахунок',
  filterUnassigned: 'З позиціями без проєкту',
  addPhoto: 'Додати накладну (фото / PDF)',
  addManual: 'Ввести накладну вручну',
  dropHint: 'Перетягніть сюди фото або PDF накладної',
  reading: 'Читаю накладну…',
  readFailed: (e: string) => `Не вдалося прочитати накладну (${e}). Заповніть дані вручну.`,
  created: 'Накладну додано',
  linkedInfo: (linked: number, applied: number) =>
    applied
      ? `Пов’язано з рахунком і перенесено проєкти (${applied})`
      : linked
        ? `Пов’язано з рахунком (${linked})`
        : '',
  empty: 'Накладних немає. Додайте першу: фото, PDF або вручну.',
  ownOnlyInfo: 'Ви бачите лише накладні, додані вами.',

  // Tabela
  colNumber: 'Номер накладної',
  colDate: 'Дата',
  colSupplier: 'Постачальник',
  colLines: 'Позиції з проєктом',
  colInvoice: 'Рахунок',
  colAddedBy: 'Додав(ла)',
  waitingInvoice: 'чекає на рахунок',
  noNumber: '(без номера)',

  // Edycja WZ
  editTitle: 'Накладна від постачальника',
  fNumber: 'Номер накладної',
  fDate: 'Дата накладної',
  fSupplier: 'Постачальник',
  fSupplierNip: 'ЄДРПОУ / РНОКПП постачальника',
  fNotes: 'Примітки',
  fFile: 'Файл',
  openFile: 'Відкрити файл',
  lines: 'Позиції',
  lName: 'Товар / послуга',
  lQty: 'Кількість',
  lUnit: 'Од.',
  lProject: 'Проєкт',
  noProject: '— без проєкту —',
  setAll: 'Призначити проєкт усім позиціям',
  addLine: 'Додати позицію',
  removeLine: 'Видалити позицію',
  save: 'Зберегти',
  saved: 'Накладну збережено',
  cancel: 'Скасувати',
  delete: 'Видалити накладну',
  confirmDelete: (n: string) => `Видалити накладну ${n}? Проєкти, які вже перейшли з неї на рахунок, залишаться.`,
  deleted: 'Накладну видалено',
  invoiceLinked: (n: string) => `Пов’язана з рахунком ${n}`,
  invoiceApplied: 'проєкти перенесено на рахунок',
  invoiceWaiting:
    'Рахунок із цим номером накладної ще не надійшов. Коли надійде, проєкти перейдуть на нього автоматично.',
  projectCreated: (n: string) => `Створено проєкт „${n}”`,

  // Raport
  reportDesc:
    'Позиції без проєкту за вибраний місяць: з накладних від постачальників (дата накладної) і з вхідних рахунків (дата складання). Заповніть їх до закриття місяця.',
  reportWz: 'Позиції накладних без проєкту',
  reportInvoices: 'Вхідні рахунки та позиції без проєкту',
  reportOnlyWz: 'Лише рахунки, пов’язані з накладними',
  reportNone: 'Усе розподілено',
  reportCsv: 'Завантажити CSV',
  reportSummary: (wz: number, inv: number) => `Потрібно описати: ${wz} поз. з накладних, ${inv} поз. з рахунків`,
  colItem: 'Позиція',
  colQty: 'Кількість',
  colNet: 'Без ПДВ',
  colGross: 'З ПДВ',
  colInvoiceNo: '№ рахунку',
  colSeller: 'Постачальник',
  colFromWz: 'З накладної',
  wholeInvoice: 'Увесь рахунок (без проєкту)',
  noLines: '(накладна без позицій)',
  hasInvoice: 'є рахунок',
  yes: 'так',

  // Panel na fakturze zakupowej
  panelTitle: 'Накладні до цього рахунку',
  panelNumbers: 'Номери накладних у рахунку',
  panelNoNumbers: 'Рахунок не містить номерів накладних. Накладну можна пов’язати вручну.',
  panelMissing: 'У програмі немає накладної з номером',
  panelLinkPlaceholder: 'Номер накладної',
  panelLink: 'Пов’язати накладну',
  panelLinked: 'Накладну пов’язано',
  panelUnlink: 'Від’єднати',
  panelApply: 'Призначити проєкти з накладних',
  panelApplyConfirm: 'Проєкти з накладних замінять поточний розподіл проєктів цього рахунку. Продовжити?',
  panelApplied: (assigned: number, total: number) => `Проєкти з накладних призначено (${assigned} з ${total} поз.)`,
  panelAppliedAt: 'Проєкти перенесено з накладних',
  panelOpenWz: 'Відкрити накладні від постачальників',

  // Rejestr: stan rozliczenia
  colState: 'Rozliczenie',
  colValue: 'Сума без ПДВ',
  state: { open: 'Nierozliczona', to_approve: 'На затвердження', settled: 'Rozliczona' } as Record<string, string>,
  filterToApprove: 'На затвердження бухгалтером',
  filterSettled: 'Rozliczone',
  tabApprove: 'На затвердження',
  approveDesc:
    'Рахунки закупівлі, пов’язані з накладними. Проєкти з накладних уже перенесено на рахунок – перевірте порівняння і затвердьте. Після затвердження накладні стають «Закриті».',
  approveEmpty: 'Немає рахунків на затвердження',
  colWz: 'WZ',
  colCheck: 'Porównanie',
  checkOk: 'zgodne',
  checkIssues: (n: number) => `${n} ${n === 1 ? 'розбіжність' : n < 5 ? 'розбіжності' : 'розбіжностей'}`,
  openInvoice: 'Відкрити рахунок',

  // Edycja WZ: ceny i podział na projekty
  lPrice: 'Cena netto',
  lValue: 'Сума без ПДВ',
  splitLine: 'Розділити на проєкти',
  splitTitle: (name: string) => `Розділити позицію «${name}» на проєкти`,
  splitWholeTitle: 'Розділити всю накладну на проєкти',
  splitWhole: 'Розділити всю накладну на проєкти',
  splitDesc:
    'Вкажіть відсоток для кожного проєкту. Кількість і сума розділяться пропорційно (позиції поділяться на частини).',
  splitPercent: '%',
  splitAddProject: 'Dodaj projekt',
  splitApply: 'Podziel',
  splitSum: (n: number) => `Razem: ${n}%`,
  splitErr: 'Виберіть щонайменше один проєкт із відсотком більше нуля',
  invoiceToApprove: 'чекає на затвердження бухгалтером',
  invoiceSettled: 'rozliczenie zatwierdzone',

  // Panel na fakturze: porównanie, propozycje, zatwierdzenie
  cmpTitle: 'Порівняння рахунку з накладними',
  cmpOk: 'Рахунок збігається з накладними',
  cmpIssues: 'Розбіжності – перевірте перед затвердженням',
  cmpInvoice: 'Faktura',
  cmpWz: 'WZ',
  cmpQty: 'Кількість',
  cmpNet: 'Netto',
  cmpRow: {
    ok: 'zgodne',
    qty: 'інша кількість',
    value: 'інша сума',
    missing_on_invoice: 'brak na fakturze',
    not_on_wz: 'немає в накладній',
  } as Record<string, string>,
  issue: {
    qty: (name: string, inv: number | null, wz: number | null) =>
      `${name}: у рахунку ${inv ?? '—'}, у накладній ${wz ?? '—'}`,
    value: (name: string, inv: number | null, wz: number | null) =>
      `${name}: netto na fakturze ${inv ?? '—'} грн, na WZ ${wz ?? '—'} грн`,
    missing_on_invoice: (name: string) => `${name}: є в накладній, немає в рахунку`,
    not_on_wz: (name: string) => `${name}: є в рахунку, немає в накладній`,
    supplier_nip: (n: string) => `Накладна ${n}: інший код постачальника, ніж у рахунку`,
    supplier_name: (n: string) => `Накладна ${n}: інша назва постачальника, ніж у рахунку`,
    total: (inv: number | null, wz: number | null) =>
      `Suma WZ (${wz ?? '—'} грн netto) większa niż faktura (${inv ?? '—'} грн netto)`,
  },
  cmpNoPrices: 'У накладних немає цін – порівняно лише товари та кількість.',
  approve: 'Затвердити',
  approveConfirmIssues: 'Є розбіжності між рахунком і накладною. Усе одно затвердити?',
  approved: 'Rozliczenie zatwierdzone',
  approvedAt: (d: string) => `Zatwierdzone ${d}`,
  statusProposed: 'На затвердження',
  statusApproved: 'Rozliczone',
  recheck: 'Porównaj ponownie',
  suggTitle: 'Відповідні накладні (пропозиція)',
  suggDesc:
    'У рахунку не вказано номерів цих накладних. Програма підібрала їх за постачальником, товарами, датою та сумою.',
  suggReason: {
    supplier: 'ten sam dostawca',
    lines: 'te same towary',
    date: 'data pasuje',
    value: 'сума вміщується в рахунок',
  } as Record<string, string>,
  suggLink: 'Пов’язати',
  suggLinkAll: 'Пов’язати всі запропоновані',

  // Projekt: koszt z WZ bez faktury
  accrualTitle: 'Матеріал з накладних, що чекає на рахунок',
  accrualDesc:
    'Оцінка за накладними постачальників без рахунку. Не входить у витрати проєкту; коли надійде рахунок, витрати рахуються лише за рахунком.',
  accrualUnpriced: (n: number) => `${n} поз. без ціни в накладній`,

  // Powiadomienie
  remindMessage: (count: number, sample: string[]) => ({
    title: `Накладна без рахунку: ${count}`,
    body: `Понад 14 днів не надійшов рахунок до ${count === 1 ? 'WZ' : `${count} WZ`}: ${sample.join('; ')}${count > sample.length ? ' …' : ''}. Уточніть у постачальника або пов’яжіть рахунок вручну.`,
  }),

  // Błędy
  errNotFound: 'Накладну не знайдено',
  errNoMigration: 'У базі ще немає таблиць накладних від постачальників (міграція 162)',
  errPickFile: 'Виберіть файл',
  errTooBig: 'Файл завеликий (ліміт 20 МБ)',
  errFileType: 'Додайте накладну як PDF або фото (JPG, PNG)',
  errUpload: 'Не вдалося зберегти файл',
  errRead: 'AI не прочитав документ',
  errNumber: 'Вкажіть номер накладної',
  errProject: 'Проєкт не знайдено',
  errMonth: 'Виберіть місяць',
  errLogin: 'Увійдіть знову',
  errAccess: 'Немає доступу',
  errNoInvoice: 'Вхідний рахунок не знайдено',
  errAlreadyDescribed: 'Рахунок уже має проєкт',
  errNoLinkedWz: 'Рахунок не має пов’язаних накладних',
  errWzNotDescribed: 'Позиції пов’язаних накладних не мають проєктів',
  errWzNotFound: (n: string) => `Накладної з номером ${n} (від цього постачальника) немає`,
  errWzOtherInvoice: 'Ця накладна вже пов’язана з іншим рахунком',
  errAction: 'Невідома операція',
}

/** Polecenie dla AI: odczyt WZ od dostawcy. */
export function WZ_AI_PROMPT(company: { name: string; nip: string | null }, projects: string[]): string {
  const projs = projects.length
    ? `\nПРОЄКТИ / ОБ’ЄКТИ компанії. Вибери проєкт ЛИШЕ тоді, коли документ явно на нього вказує (адреса доставки, назва об’єкта, одержувач); інакше null:\n${projects.map(p => `- ${p}`).join('\n')}\n`
    : ''
  return `Прочитай додану видаткову накладну (або ТТН) від постачальника. Одержувач – наша компанія: "${company.name}"${company.nip ? `, код ${company.nip}` : ''}. Постачальник – друга сторона.
${projs}
Відповідай ВИКЛЮЧНО одним об’єктом JSON (без коментарів, без \`\`\`):
{
 "number": номер документа точно як у документі (напр. "РН-0000123") або null,
 "issue_date": дата документа "YYYY-MM-DD" або null,
 "supplier_name": назва постачальника або null,
 "supplier_tax_id": код ЄДРПОУ (8 цифр) або РНОКПП (10 цифр) постачальника, лише цифри, або null,
 "project": назва проєкту зі списку або null,
 "items": [{ "name": назва товару (повна, мовою документа), "quantity": кількість числом, "unit": одиниця ("шт", "кг", "м2", "м.п."…) }]
}
Не вгадуй — відсутні дані це null.`
}
