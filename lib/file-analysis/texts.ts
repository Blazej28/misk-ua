import { APP_LOCALE } from '@/lib/country'
import type { EngineLabels } from './engine'

/** Teksty modułu „Analiza plików” (PL). W SK/UA ten sam plik w języku wersji. */

export const FA_LANG = 'українська'
export const FA_LOCALE = 'uk-UA'
export const FA_PATH = '/analiza-plikow'
/** Бухгалтерські поняття для AI (українські програми: Дт/Кт) */
export const FA_ACCOUNTING_HINT =
  'Дані з бухгалтерських програм (1С, BAS, M.E.Doc): «Дт»/«Кт» (дебет/кредит), журнал (напр. ЗАРПЛАТА, БАНК, КАСА), рахунок розрахунків (напр. 661 з оплати праці) – сальдо рахунку це Кт − Дт або Дт − Кт (напиши, що обрала).'

export const FA_LABELS: EngineLabels = {
  total: 'РАЗОМ',
  status: 'Статус',
  onlyA: 'Лише у файлі A',
  onlyB: 'Лише у файлі B',
  different: 'Різниця',
  same: 'Збігається',
  diff: 'Різниця',
  item: 'Pozycja',
  valueA: 'Plik A',
  valueB: 'Plik B',
  sum: 'razem',
  wholeKey: '(brak w drugim pliku)',
  agg: {
    sum: 'Сума',
    count: 'Кількість рядків',
    avg: 'Середнє',
    min: 'Найменше',
    max: 'Найбільше',
    first: 'Перше значення',
    last: 'Останнє значення',
    count_distinct: 'Кількість різних',
    join: 'Значення',
  },
  empty: '(порожньо)',
}

/** Przykładowe polecenia na start (kafelki). `files` = ile plików potrzeba. */
export const FA_EXAMPLES: { label: string; prompt: string; files?: number }[] = [
  {
    label: 'Порівняй два файли',
    prompt:
      'Порівняй обидва файли за номером документа і сумою. Покажи, чого бракує в якому файлі і де суми відрізняються.',
    files: 2,
  },
  {
    label: 'Зарплата і виплати',
    prompt:
      'Для кожної особи (рахунок розрахунків) підсумуй нарахування зарплати і виплати з банку, порахуй різницю і покажи лише осіб, у яких не збігається.',
  },
  {
    label: 'Сума за контрагентом',
    prompt: 'Підсумуй суми за контрагентом і відсортуй від найбільшої. Додай рядок РАЗОМ.',
  },
  {
    label: 'Звіт по місяцях',
    prompt: 'Зроби зведення: рядки – контрагенти, стовпці – місяці, у клітинках сума.',
  },
  {
    label: 'Вибери рядки',
    prompt: 'Вибери лише рядки, де опис містить слово «повернення», і відсортуй їх за датою.',
  },
  { label: 'Розділити на аркуші', prompt: 'Розділи таблицю на окремі аркуші за контрагентом.' },
  {
    label: 'Розділи на аркуші',
    prompt: 'Розділи таблицю на окремі аркуші за контрагентом.',
  },
  {
    label: 'Знайди дублікати',
    prompt: 'Знайди рядки, які повторюються (той самий номер документа і сума), і покажи їх разом.',
  },
  {
    label: 'Об’єднай файли',
    prompt: 'Об’єднай усі файли в одну таблицю, відсортуй за датою і додай рядок РАЗОМ.',
    files: 2,
  },
  {
    label: 'Зроби PDF',
    prompt: 'Зроби з цієї таблиці зручний PDF для друку з підсумком наприкінці.',
  },
]

export const FA = {
  title: 'Аналіз файлів Excel',
  subtitle:
    'Завантажте один або кілька файлів Excel чи CSV і напишіть своїми словами, що зробити. MiSKA порівняє, вибере, відсортує, розділить і підсумує, а результат ви завантажите як Excel, CSV або PDF.',
  privacy:
    'Файл відкривається лише у вашому браузері й не зберігається на сервері. MiSKA бачить тільки назви стовпців і кілька прикладів рядків, щоб скласти план, а рахує програма на всьому файлі.',
  savedUntil: (when: string) =>
    `Збережено в цьому браузері до ${when} (доба від останньої зміни, вихід з акаунта очищає).`,
  notSaved: 'Цей браузер не дозволяє запам’ятати файли – після виходу з екрана їх треба завантажити знову.',
  clearAll: 'Очистити',
  drop: 'Перетягніть сюди файли або натисніть, щоб вибрати',
  dropHint: 'Excel (.xlsx) або CSV, до 50 МБ кожен, макс. 10 файлів. Кожен аркуш – окрема таблиця.',
  addMore: 'Додати файл',
  remove: 'Видалити',
  rows: (n: number) => `${n.toLocaleString(FA_LOCALE)} рядків`,
  cols: (n: number) => `${n} стовпців`,
  noHeader: 'без заголовків – стовпці названі як в Excel (A, B, C…)',
  flattened: 'друк розкладено: один рядок на відомість, складові та внески як стовпці',
  preview: 'Перегляд',
  examplesTitle: 'Приклади команд',
  instructionLabel: 'Що зробити?',
  instructionPlaceholder:
    'Напр. «Порівняй виписку з банку з відомістю зарплати за прізвищем і покажи, кому виплатили менше або більше»',
  run: 'Зробити',
  running: 'MiSKA складає план…',
  computing: 'Рахую на всьому файлі…',
  refine: 'Виправити результат',
  refinePlaceholder: 'Напр. «додай стовпець з місяцем» або «покажи також ті, що збігаються»',
  refineRun: 'Виправити',
  startOver: 'Нова команда',
  result: 'Результат',
  whatDone: 'Що я зробила',
  steps: 'Кроки (для перевірки)',
  summary: 'Підсумок',
  rowsInResult: (n: number) => `Рядків у результаті: ${n.toLocaleString(FA_LOCALE)}`,
  sumOf: (col: string, v: string) => `Сума «${col}»: ${v}`,
  sheets: (n: number) => `Аркушів: ${n}`,
  dedupeWarn: (n: number) => `Видалено повторені рядки: ${n}`,
  lookupWarn: (n: number) => `Рядків без пари в другому файлі: ${n}`,
  lookupUnusedWarn: (n: number) => `Рядків з другої таблиці без відповідної особи (не враховано): ${n}`,
  lookupAmbiguousWarn: (n: number) =>
    `Рядків з другої таблиці, що підходять кільком особам одразу (не враховано, перевірте описи): ${n}`,
  previewLimit: (n: number) => `Показую перші ${n} рядків – у завантаженому файлі все.`,
  downloadXlsx: 'Завантажити Excel',
  downloadCsv: 'Завантажити CSV',
  downloadPdf: 'Завантажити PDF',
  question: 'MiSKA питає',
  errNoFiles: 'Спочатку додайте файл.',
  errNoInstruction: 'Напишіть, що зробити з файлом.',
  errTooBig: (name: string) => `Файл «${name}» більший за 50 МБ. Розділіть його на менші частини.`,
  errOldFormat: (name: string) =>
    `Файл «${name}» у старому форматі. Відкрийте його в Excel і збережіть як .xlsx або .csv.`,
  errBadType: (name: string) =>
    `Файл «${name}» не є таблицею. Приймаю лише Excel (.xlsx, .xlsm) і текстові файли CSV/TXT.`,
  errNotExcel: (name: string) =>
    `Файл «${name}» має розширення Excel, але всередині це не файл Excel. Не відкриваю його – збережіть його в Excel ще раз як .xlsx.`,
  errNotText: (name: string) =>
    `Файл «${name}» має розширення CSV/TXT, але всередині програма, архів або інший двійковий файл. Не відкриваю його.`,
  safety: {
    macros: 'макроси вимкнено – читаю лише значення клітинок',
    embedded: 'вбудовані об’єкти пропущено',
    external: 'посилання на інші файли пропущено',
  },
  safetyTitle:
    'З міркувань безпеки макроси, вбудовані програми та об’єкти, посилання на інші файли і формули ніколи не запускаються – читаю лише збережені значення клітинок.',
  suggestTitle: 'MiSKa пропонує для цих файлів',
  suggestHint: 'Натисніть – і я одразу зроблю, або напишіть власну команду нижче.',
  kind: (k: string) => `rozpoznany: ${k}`,
  errRead: 'Не вдалося прочитати файл.',
  errEmpty: 'У файлі немає даних.',
  errAi: 'MiSKA не склала план. Спробуйте написати команду інакше або за хвилину.',
  errRun: 'Не вдалося виконати команду на файлі:',
  pdfPage: (n: number, of: number) => `Сторінка ${n} з ${of}`,
  pdfGenerated: (d: string) => `Створено в Моїй Супер Бухгалтерці ${d}`,
  tableA: 'A',
  tableB: 'B',
  fromMiska: 'Файл з чату MiSKA',
}

/** Polecenie do arkusza w czacie MiSKI (tekst bez polskich znaków, małe litery) → otwórz Analizę plików. */
export const FA_INTENT =
  /(^|[^a-zа-яіїєґ])(порівня|порiвня|сравни|різниц|разниц|підсум|сумуи|суммир|відсорту|сорту|витягн|вибери рядк|розділи|раздели|об.?єдна|объедини|звед|аналіз|анализ|проаналізуи|дублікат|дубликат|повтор|фільтр|фильтр|pdf|перевір|porownaj|roznic|zsumuj|posortuj|wyciagnij|podziel)/

export const FA_CHAT = {
  opening: 'Відкриваю «Аналіз файлів» з цим аркушем і вашою командою – результат завантажите як Excel, CSV або PDF.',
}

const OPS: Record<string, string> = {
  eq: '=',
  neq: '≠',
  contains: 'містить',
  not_contains: 'не містить',
  starts_with: 'починається з',
  ends_with: 'закінчується на',
  gt: '>',
  gte: '≥',
  lt: '<',
  lte: '≤',
  empty: 'порожнє',
  not_empty: 'не порожнє',
  in: 'одне з',
}
const cond = (c: { col: string; op: string; value?: unknown }) =>
  `„${c.col}” ${OPS[c.op] ?? c.op}${c.value === undefined || c.op === 'empty' || c.op === 'not_empty' ? '' : ` ${Array.isArray(c.value) ? c.value.join(', ') : String(c.value)}`}`

/** Krok planu po ludzku (lista „Kroki” pod wynikiem). */
export function stepLabel(s: import('./types').Step, tableName: (id: string) => string): string {
  switch (s.op) {
    case 'use':
      return `Беру таблицю ${tableName(s.table)}`
    case 'header_row':
      return `Заголовки з рядка ${s.row}`
    case 'filter':
      return `Залишаю рядки, де ${[
        ...(s.all ?? []).map(cond).join(' і '),
        s.any?.length ? `(${s.any.map(cond).join(' або ')})` : '',
      ]
        .filter(Boolean)
        .join(' і ')}`
    case 'sort':
      return `Сортую за ${s.by.map(b => `«${b.col}»${b.desc ? ' за спаданням' : ''}`).join(', ')}`
    case 'select':
      return `Залишаю стовпці: ${s.cols.join(', ')}`
    case 'rename':
      return `Змінюю назви стовпців: ${s.map.map(m => `${m.from} → ${m.to}`).join(', ')}`
    case 'add_column':
      return `Новий стовпець «${s.name}» = ${s.expr}`
    case 'group':
      return `Групую за ${s.by.map(b => `«${b}»`).join(', ') || 'усім'} і рахую: ${s.aggs.map(a => a.as || `${a.fn} ${a.col ?? ''}`).join(', ')}`
    case 'pivot':
      return `Зведена таблиця: рядки ${s.rows.join(', ')}, стовпці «${s.cols}», значення «${s.value}»`
    case 'dedupe':
      return s.cols?.length ? `Видаляю повтори за: ${s.cols.join(', ')}` : 'Видаляю повторені рядки'
    case 'compare':
      return `Порівнюю з ${tableName(s.with)} за ${s.keys.map(k => `${k.a} = ${k.b}`).join(', ')}${s.values?.length ? `; суми: ${s.values.map(v => `${v.a} ↔ ${v.b}`).join(', ')}` : ''}`
    case 'lookup':
      return `Підтягую з ${tableName(s.from)} стовпці ${s.cols.join(', ')} (за ${s.keys.map(k => `${k.a} = ${k.b}`).join(', ')})`
    case 'blocks':
      return `Розгортаю друковану форму: новий рядок від ${s.start.map(cond).join(' або ')}${s.stop?.length ? `, кінець при ${s.stop.map(cond).join(' або ')}` : ''}${[...(s.carry ?? []), ...(s.fields ?? [])].length ? `; стовпці ${[...(s.carry ?? []), ...(s.fields ?? [])].map(c => `«${c.as}»`).join(', ')}` : ''}, описи з сумами як стовпці`
    case 'save':
      return `Запамʼятовую результат як «${s.as}»`
    case 'append':
      return `Додаю рядки з: ${s.tables.map(tableName).join(', ')}`
    case 'split':
      return `Розділяю на аркуші за «${s.by}»`
    case 'total':
      return 'Додаю рядок РАЗОМ'
    case 'limit':
      return `Залишаю перші ${s.n} рядків`
  }
}

/** Plan zastępczy, gdy MiSKa zamiast porównać dwie listy płac zadała pytanie (plan-ai.ts). */
export const FA_FALLBACK = {
  title: 'Різниці зарплатних відомостей',
  explanation: (a: string, b: string) =>
    `Порівняла «${a}» (файл A) з «${b}» (файл B) за працівником і номером відомості, за всіма позиціями: складовими, внесками, податком, витратами і сумою до виплати. Показую лише різниці та відомості, яких немає в одному з файлів.`,
}
