import { APP_LOCALE, APP_TIME_ZONE } from '@/lib/country'

/**
 * Pakiet dla deweloperów i budowlanki – wszystkie teksty (dziennik budowy, przypinanie kosztów do pozycji budżetu,
 * ostrzeżenia, opłacalność, cashflow, zestawienie dla banku, WhatsApp i MiSKa).
 * Jedyny plik pakietu różny w PL, SK i UA – reszta kodu (lib/construction/*, components/construction/*) jest wspólna.
 */
export const CONSTR_LOCALE = 'uk-UA'
export const CONSTR_CURRENCY = 'грн'
/** Strefa czasu kraju (data wpisu „dziś”) */
export const CONSTR_TZ = APP_TIME_ZONE
export const fmtMoney = (n: number) =>
  `${(Math.round((Number(n) || 0) * 100) / 100).toLocaleString(CONSTR_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${CONSTR_CURRENCY}`
export const fmtDate = (iso: string | null | undefined) =>
  iso ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}` : '—'

export const DIARY_T = {
  title: 'Журнал робіт',
  intro:
    'Фото та записи з будови: хід робіт, проблеми, поставки й приймання. Запис додасте тут або надіславши MiSKA у WhatsApp фото з підписом «журнал» і назвою проєкту.',
  needsMigration: 'Журнал робіт буде доступний після оновлення бази даних.',
  add: 'Додати запис',
  dialog: 'Новий запис у журналі робіт',
  fDate: 'Дата',
  fKind: 'Тип',
  fText: 'Опис',
  fTextPh: 'напр. Залито перекриття над першим поверхом, технагляд прийняв армування',
  fPhotos: 'Фото або файли',
  fPhotosHint: 'Можна вибрати кілька одразу (фото, PDF).',
  fStage: 'Етап (позиція бюджету)',
  noStage: '— без етапу —',
  save: 'Зберегти запис',
  cancel: 'Скасувати',
  saved: 'Запис збережено в журналі',
  deleted: 'Запис видалено',
  deleteConfirm: 'Видалити цей запис із журналу робіт? Фото буде видалено із запису.',
  empty: 'Журнал порожній. Додайте перший запис або надішліть фото з будови у WhatsApp з підписом «журнал».',
  textOrPhoto: 'Додайте опис або фото',
  tooBig: 'файл завеликий (макс. близько 3,8 МБ на файл)',
  photos: (n: number) => `${n} фото`,
  filterAll: 'Усі',
  filterPhotos: 'Лише з фото',
  showMore: 'Показати старіші',
  kinds: {
    progress: 'Хід робіт',
    problem: 'Проблема',
    delivery: 'Поставка',
    inspection: 'Приймання / контроль',
    note: 'Нотатка',
  } as Record<string, string>,
  sources: { panel: 'панель', whatsapp: 'WhatsApp', app: 'чат MiSKA' } as Record<string, string>,
  workersJournal: 'Записи працівників з WhatsApp (Працівники на будовах)',
}

export const ASSIGN_T = {
  assignTo: 'Прив’язати до позиції…',
  assigned: 'прив’язано',
  unassign: 'Відв’язати',
  done: 'Витрату прив’язано до позиції',
  undone: 'Витрату відв’язано',
  needsMigration: 'Прив’язка витрат до позицій буде доступна після оновлення бази даних.',
  hint: 'Кожну витрату можна прив’язати до конкретної позиції кошторису – тоді вона рахується лише в ній.',
}

export type AlertCode = 'over_forecast' | 'line_over' | 'late' | 'project_late' | 'loss' | 'cash_gap' | 'financing_now'

export const ALERT_T = {
  title: 'Попередження проєкту',
  allGood: 'Без попереджень: прогноз вкладається в бюджет, етапи йдуть за планом.',
  over_forecast: (diff: string, pct: number) => `Прогноз витрат перевищує бюджет на ${diff} (+${pct}%).`,
  line_over: (names: string) => `Перевищені позиції: ${names}.`,
  late: (names: string) => `Етапи із запізненням: ${names}.`,
  project_late: (date: string) => `Строк завершення проєкту минув ${date}, а не всі етапи завершено.`,
  loss: (diff: string) => `Прогноз витрат вищий за плановий продаж – проєкт може дати збиток близько ${diff}.`,
  cash_gap: (amount: string) =>
    `До кінця проєкту з надходжень проєкту забракне близько ${amount} – це треба профінансувати з інших коштів (кредит, внесок партнерів).`,
  financing_now: (amount: string) => `На сьогодні проєкт витратив на ${amount} більше, ніж надійшло від клієнта.`,
  notifTitle: (project: string) => `Проєкт «${project}»: попередження бюджету`,
  notifMore: 'Деталі в картці проєкту → Бюджет проєкту.',
}

export const PROFIT_T = {
  title: 'Рентабельність інвестиції',
  intro:
    'Дохід від продажу проти витрат: прибуток, маржа й повернення вкладених коштів. Змініть припущення повзунками, щоб перевірити варіанти.',
  colPlan: 'План',
  colForecast: 'Прогноз',
  colWhatIf: 'Ваш варіант',
  revenue: 'Дохід без ПДВ',
  cost: 'Витрати без ПДВ',
  profit: 'Прибуток',
  margin: 'Маржа',
  roi: 'ROI (прибуток ÷ витрати)',
  roiYear: 'ROI річний',
  months: (n: number) => `тривалість: ${n} міс.`,
  revenueChange: 'Зміна ціни продажу',
  costChange: 'Зміна витрат',
  financing: 'Вартість фінансування (напр. відсотки кредиту)',
  noRevenue: 'Встановіть «Плановий продаж без ПДВ» у бюджеті, щоб порахувати маржу й ROI.',
  cashflowTitle: 'Cashflow проєкту: план і факт',
  cashflowHint:
    'Наростаючим підсумком: надходження від продажу мінус витрати. План: продаж рівномірно на час проєкту, витрати за етапами бюджету. Факт: рахунки продажу й витрати за датами документів.',
  cfPlan: 'План (наростаючим)',
  cfActual: 'Факт (наростаючим)',
  cfEmpty: 'Немає даних для графіка – додайте бюджет або рахунки до проєкту.',
}

export const REPORT_T = {
  button: 'Звіт для банку й партнерів',
  short: 'Звіт',
  title: 'Звіт по проєкту',
  subtitle: 'для банку, інвесторів і партнерів',
  slogan: 'MiSK – ваш бізнес-портфель',
  generated: (d: string) => `Станом на ${d}`,
  print: 'Друк / зберегти PDF',
  csv: 'Завантажити CSV',
  back: 'Назад',
  loading: 'Завантаження…',
  noAccess: 'Немає доступу до цього проєкту',
  sProject: 'Проєкт',
  buyer: 'Замовник',
  address: 'Місце реалізації',
  period: 'Період',
  status: 'Статус',
  sSummary: 'Фінансовий підсумок (без ПДВ)',
  revenuePlan: 'Плановий продаж',
  revenueActual: 'Виставлено рахунків',
  received: 'Надійшло від клієнтів (з ПДВ)',
  receivable: 'До отримання (з ПДВ)',
  costPlan: 'Бюджет витрат',
  costActual: 'Фактичні витрати',
  costForecast: 'Прогноз витрат на кінець',
  unpaidCosts: 'Витрати до оплати (з ПДВ)',
  profitForecast: 'Прогнозований прибуток',
  margin: 'Маржа (прогноз)',
  roi: 'ROI (прогноз)',
  progress: 'Виконання робіт (за бюджетом)',
  sBudget: 'Бюджет за позиціями',
  colLine: 'Позиція',
  colDates: 'Строк',
  colProgress: 'Вик.',
  colPlan: 'План',
  colActual: 'Факт',
  colLeft: 'Залишок',
  colForecast: 'Прогноз',
  unassigned: 'Витрати без позиції бюджету',
  total: 'Разом',
  sAlerts: 'Попередження',
  sDiary: 'Останні записи журналу робіт',
  noDiary: 'Записів немає.',
  footer: 'Дані з програми MiSK на основі рахунків, витрат і бюджету проєкту. Прогноз – це оцінка.',
  statuses: { active: 'триває', finished: 'завершено', settled: 'розраховано' } as Record<string, string>,
  csvName: (name: string) => `zvit-${name}.csv`,
}
const L = '\\p{L}*'

const re = (src: string) => new RegExp(src.replace(/\{L\}/g, L), 'u')

/** Odpowiedzi WhatsApp / czatu MiSKi. Wzorce działają na tekście po normalizeText (małe litery, bez polskich znaków). */
export const CONSTR_WA = {
  /** Podpis zdjęcia (albo początek tekstu), który kieruje wpis do dziennika budowy */
  diaryWords: re(
    "(^|[\\s,.;:!(])(журнал{L}|щоденник{L}|до журналу|з будови|з об'єкта|з обєкта|хід робіт|фото з будови|dziennik{L})(?=$|[\\s,.;:!)])",
  ),
  /** Rodzaj wpisu z treści */
  problemWords: re('(^|\\s)(проблем{L}|дефект{L}|аварі{L}|тріщин{L}|протік{L}|брак{L})(?=$|[\\s,.;:!])'),
  deliveryWords: re('(^|\\s)(постав{L}|привезл{L}|привіз{L}|розвантаж{L})(?=$|[\\s,.;:!])'),
  inspectionWords: re('(^|\\s)(прийма{L}|прийня{L}|технагляд{L}|нагляд{L}|контрол{L}|перевір{L})(?=$|[\\s,.;:!])'),
  /** Pytanie o budżet: „ile zostało na …”, „budżet projektu …” */
  budgetQuestion: re(
    '(^|\\s)(скільки (мені |нам )?(залишилось|залишилося|лишилось|лишилося|залишається)|бюджет{L}|перевищен{L}|прогноз{L} витрат{L})(?=$|[\\s,.;:!?])',
  ),
  /** Słowa pomijane przy szukaniu nazwy pozycji */
  stopWords: [
    'скільки',
    'залишилось',
    'залишилося',
    'лишилось',
    'лишилося',
    'залишається',
    'ще',
    'мені',
    'нам',
    'на',
    'в',
    'у',
    'до',
    'з',
    'бюджет',
    'бюджеті',
    'бюджету',
    'проєкт',
    'проєкті',
    'проєкту',
    'позиція',
    'позицію',
    'позиції',
    'журнал',
    'журналу',
    'будови',
    'будова',
    'будові',
    'перевищено',
    'прогноз',
    'витрат',
    'витрати',
    'якии',
    'як',
    'чи',
    'і',
    'а',
  ],
  diarySaved: (project: string, n: number) => `📒 Збережено в журналі робіт «${project}»${n ? ` (${n} фото)` : ''}.`,
  diarySaving: (project: string, n: number) => `📒 Зберігаю ${n} фото в журналі робіт «${project}»…`,
  diaryNoProject: (names: string) =>
    `До якого проєкту додати запис? Напишіть назву в підписі, напр. «журнал ${names}».`,
  diaryNoProjects: 'У цій фірмі ще немає проєктів. Створіть проєкт у Рахунки → Проєкти.',
  diaryForbidden: 'У вас немає доступу до модуля Проєкти в цій фірмі.',
  diaryError: 'Не вдалося зберегти запис у журналі. Спробуйте ще раз за хвилину.',
  diaryEmpty: 'Допишіть, що записати в журнал (опис або фото).',
  budgetNoProjects:
    'Жоден проєкт у цій фірмі ще не має бюджету. Бюджет налаштуєте в картці проєкту → «Бюджет проєкту».',
  budgetWhichProject: (names: string) => `Якого проєкту стосується питання? Напр. ${names}.`,
  budgetLine: (
    project: string,
    line: string,
    plan: string,
    actual: string,
    left: string,
    pct: string,
    forecast: string,
    over: boolean,
  ) =>
    `📊 ${project} → ${line}: план ${plan}, витрачено ${actual}${pct}, ${over ? `ПЕРЕВИЩЕНО на ${left}` : `залишилось ${left}`}. Прогноз на кінець: ${forecast}.`,
  budgetProject: (project: string, plan: string, actual: string, left: string, forecast: string) =>
    `📊 ${project}: бюджет ${plan}, витрачено ${actual}, залишилось ${left}. Прогноз витрат на кінець: ${forecast}.`,
  budgetTop: 'Найбільше залишилось на:',
  budgetLineNotFound: (q: string) => `Не знайшла позицію «${q}» у бюджеті – показую весь проєкт.`,
  link: (path: string) => `Деталі: ${path}`,
}

/** Pytanie „ile zostało” liczy się jako pytanie o budżet tylko z jednym z tych słów (żeby nie łapać pytań o podatki). */
export const BUDGET_CONTEXT = re(
  '(^|\\s)(бюджет{L}|проєкт{L}|позиці{L}|будов{L}|етап{L}|кошторис{L}|інвестиці{L})(?=$|[\\s,.;:!?])',
)
