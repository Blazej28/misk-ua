import { APP_LOCALE } from '@/lib/country'

/**
 * Teksty i słowa kraju dla rejestru umów pracowniczych (Kadry → Umowy → „Rejestr umów i aneksów”),
 * poleceń MiSKi / WhatsApp („przygotuj umowę…”) i aneksów. Jedyny plik rejestru różny w PL, SK i UA –
 * logika (register.ts, register-server.ts) jest wspólna.
 *
 * Wersja: UKRAIŃSKA (КЗпП: трудовий договір; ЦК, гл. 63: договір про надання послуг).
 */

export const COUNTRY = 'UA' as const

export const RT = {
  locale: 'uk-UA',
  currency: 'грн',
  /** Zlecenie bez kwoty = minimalna stawka godzinowa z ustawy (tylko PL). */
  minimumRateAllowed: false,
  /** Oświadczenie zleceniobiorcy do celów ZUS w generatorze (tylko PL). */
  zusStatement: false,
  /** Słowo przed numerem identyfikacyjnym firmy w nagłówku PDF. */
  taxIdLabel: 'ЄДРПОУ',
  pageLabel: (i: number, n: number) => `Сторінка ${i} з ${n}`,
  draftWatermark: 'ПРОЄКТ – НЕ ПІДПИСУВАТИ',

  status: {
    draft: 'Проєкт',
    to_sign: 'На підписання',
    signed: 'Підписаний',
    active: 'Чинний',
    expiring: 'Закінчується',
    ended: 'Завершений',
  },
  statusHint: {
    draft: 'Проєкт – перевірте текст і затвердьте, перш ніж передати на підпис',
    to_sign: 'Очікує підписів обох сторін і скану підписаного договору',
    signed: 'Підписаний, набуде чинності пізніше',
    active: 'Підписаний і чинний',
    expiring: 'Закінчується протягом 30 днів',
    ended: 'Строк минув або договір припинено',
  },
  docType: { contract: 'Договір', annex: 'Додаткова угода' },
  kind: { civil_law: 'Цивільно-правовий договір', employment_contract: 'Трудовий договір' },
  /** „do umowy …” w tytule aneksu */
  kindGenitive: { civil_law: 'цивільно-правового договору', employment_contract: 'трудового договору' },
  source: { web: 'веб-панель', whatsapp: 'WhatsApp', miska: 'MiSKa' },

  /** Nazwy danych, o które MiSKa dopytuje (kolejność pytań). */
  fields: {
    worker: 'особа з картотеки (ім’я та прізвище)',
    start: 'з якої дати діє договір (перший робочий день)',
    period: 'до якої дати або „безстроково”',
    position: 'посада / вид робіт',
    salary: 'місячний оклад до оподаткування',
    hourly_rate: 'оплата за годину',
    work_time: 'режим роботи (повний робочий день, неповний, 1/2 ставки)',
    workplace: 'місце роботи',
    pesel: 'РНОКПП працівника',
    address: 'адреса проживання працівника',
    effective: 'з якої дати діє додаткова угода',
    change: 'що змінює додаткова угода (оклад, посаду, строк)',
  } as Record<string, string>,
  answerExample:
    'напр. „посада комірник, оклад 18000 грн, повний робочий день, місце роботи Київ, з 1.1.2027 безстроково”',

  legalReview:
    'Зразок програми – перед використанням потребує юридичної перевірки (перевірте текст з юристом або бухгалтером з кадрів; MiSK не надає юридичних консультацій).',
  legalReviewShort: 'Потребує юридичної перевірки',
  templateApproved: 'Затверджений шаблон компанії',
  templateNotApproved: 'Шаблон компанії не затверджено',
  approveTemplate: 'Затвердити шаблон',
  templateApprovedToast: 'Шаблон затверджено – з нього можна готувати договори на підпис.',
  templateNeedsApproval:
    'Цей шаблон компанії не затверджено. Затвердьте його („Затвердити шаблон”) або виберіть зразок програми.',

  // ——— panel ———
  registerTitle: 'Реєстр договорів і додаткових угод',
  registerHelp:
    'Кожен договір і додаткова угода з історією. Згенерований договір – це проєкт, доки ви його не затвердите; підписаним він стає лише після завантаження скану (або ручної позначки).',
  filterAll: 'Усі',
  colPerson: 'Особа',
  colDocument: 'Документ',
  colPeriod: 'Строк',
  colStatus: 'Статус',
  colSource: 'Джерело',
  colActions: 'Дії',
  indefinite: 'безстроково',
  empty:
    'У реєстрі немає договорів. Підготуйте договір генератором або попросіть MiSKA, напр. „підготуй трудовий договір для Івана Петренка”.',
  missingBadge: (n: number) => `бракує даних: ${n}`,
  preview: 'Перегляд PDF',
  fill: 'Доповнити дані',
  approve: 'Затвердити на підпис',
  approveConfirm:
    'Затвердити проєкт? Програма збереже PDF у документах особи й оновить картку. Договір отримає статус „На підписання” – підписаним стане лише після завантаження скану.',
  approved: 'Затверджено. Роздрукуйте договір у двох примірниках і після підписання завантажте скан.',
  uploadScan: 'Завантажити підписаний скан',
  scanSaved: 'Скан збережено – договір має статус „Підписаний”.',
  markSigned: 'Позначити як підписаний (без скану)',
  markSignedConfirm:
    'Позначити договір як підписаний без скану? Робіть це лише тоді, коли обидві сторони справді його підписали.',
  markedSigned: 'Позначено як підписаний.',
  addAnnex: 'Додати додаткову угоду',
  terminate: 'Припинити договір',
  terminateDate: 'Дата припинення',
  terminated: 'Договір припинено.',
  deleteDraft: 'Видалити проєкт',
  deleted: 'Проєкт видалено.',
  openFile: 'Відкрити файл',
  openScan: 'Відкрити скан',
  history: 'Історія',
  save: 'Зберегти',
  cancel: 'Скасувати',
  annexTitle: 'Нова додаткова угода',
  annexHelp: 'Заповніть лише те, що змінюється. Угода створюється як проєкт – затверджуєте її так само, як договір.',
  annexEffective: 'Угода діє з',
  annexEnd: 'Нова дата закінчення договору',
  annexIndefinite: 'Безстроково',
  annexCreated: 'Проєкт додаткової угоди збережено в реєстрі.',
  fillTitle: 'Доповнити дані договору',
  filled: 'Дані збережено.',
  labels: {
    start: 'Діє з',
    end: 'Діє до (порожньо = безстроково)',
    position: 'Посада / вид робіт',
    salary: 'Місячний оклад до оподаткування',
    hourly_rate: 'Оплата за годину',
    work_time: 'Режим роботи',
    workplace: 'Місце роботи',
    pesel: 'РНОКПП',
    address: 'Адреса проживання',
  } as Record<string, string>,
  draftSaved: 'Проєкт договору збережено в реєстрі (статус „Проєкт”). Затвердьте його, коли текст буде готовий.',
  saveDraft: 'Зберегти як проєкт',
  approveAndDownload: 'Затвердити на підпис і завантажити',
  errors: {
    notFound: 'Договір не знайдено',
    notDraft: 'Затвердити можна лише проєкт',
    stillMissing: (list: string) => `Спочатку доповніть: ${list}`,
    notToSign: 'Цей договір не очікує підпису',
    notSigned: 'Додаткову угоду можна додати лише до підписаного договору',
    annexEmpty: 'Вкажіть, з якої дати діє угода, і хоча б одну зміну',
    save: 'Не вдалося зберегти',
    pdf: 'Не вдалося підготувати PDF',
    noWorker: 'Особу не знайдено в картотеці',
  },

  // ——— MiSKa / WhatsApp ———
  chat: {
    forbidden:
      'Трудові договори готує особа з правом „Кадри та зарплата” в цій компанії. Попросіть власника надати доступ.',
    moduleOff: 'Модуль Кадри в цій компанії вимкнено.',
    noWorkers: 'У картотеці ще нікого немає. Додайте особу в Кадрах, потім напишіть ще раз.',
    whichWorker: (names: string) =>
      `Для кого підготувати договір? Напишіть ім’я та прізвище з картотеки${names ? `, напр. ${names}` : ''}.`,
    whichKind: 'Який договір підготувати: „трудовий договір” чи „цивільно-правовий договір” (надання послуг)?',
    noContractForAnnex: (who: string) =>
      `${who} не має в реєстрі підписаного договору, тому додаткову угоду не готую. Спочатку затвердьте договір і завантажте його скан.`,
    ask: (what: string, kind: string, who: string) =>
      `📝 Почала проєкт: ${kind} – ${who}. Бракує: ${what}.\nВідповідайте одним повідомленням, ${RT.answerExample}.`,
    askMore: (what: string) => `Дякую, зберегла. Ще бракує: ${what}.`,
    ready: (kind: string, number: string, who: string, link: string) =>
      `📄 Проєкт готовий: ${kind} № ${number} – ${who} (статус: Проєкт).\nПеревірте текст і затвердьте на підпис: ${link}\nДоговір НЕ підписаний. Після підписання надішліть мені фото або скан з приміткою „підписаний договір”.`,
    annexReady: (number: string, who: string, link: string) =>
      `📄 Проєкт додаткової угоди № ${number} – ${who} готовий (статус: Проєкт). Перевірте й затвердьте: ${link}`,
    legalNote: 'Зразок програми перед підписанням потребує юридичної перевірки.',
    error: 'Не вдалося зберегти проєкт договору. Спробуйте ще раз за хвилину.',
    scanAssigned: (who: string, number: string) =>
      `✅ Скан призначено: ${who}, договір ${number} – статус „Підписаний”.`,
    scanAssignedAnnex: (who: string, number: string) =>
      `✅ Скан призначено: ${who}, додаткова угода ${number} – статус „Підписана”, зміни внесено в картку.`,
    scanUnsigned: (who: string, number: string) =>
      `📎 Файл додала до договору ${number} (${who}), але не бачу підписів обох сторін, тому статус залишається „На підписання”. Коли договір буде підписано, позначте це в Кадри → Договори.`,
    scanWorkerOnly: (who: string) =>
      `📎 Файл додала до документів: ${who} (підписаний договір). У реєстрі не було договору цієї особи, що очікує підпису.`,
    scanUnknown:
      'Не розпізнала, чий це договір, тому зберегла файл у „Мої документи”. Допишіть ім’я та прізвище працівника або призначте файл у Кадри → Договори.',
    scanReading: '📄 Отримала скан договору. Визначаю, кому він належить, і за хвилину напишу, куди його додала.',
    scanUnsupported: 'Скан договору приймаю як PDF або фото (JPG, PNG).',
    helpLine:
      '• „підготуй трудовий / цивільно-правовий договір для Івана Петренка з 1.1. …” – проєкт договору з картотеки (допитаю про відсутні дані); „додаткова угода для Івана Петренка: оклад 20000 грн з 1.2.”; фото або PDF з приміткою „підписаний договір” – скан потрапить до потрібної особи',
  },
}

/** Wymiar czasu pracy słowami do umowy. */
export const workTimeText = (num: number, den: number) =>
  num >= den ? 'повний робочий день, 40 годин на тиждень' : `неповний робочий час (${num}/${den} ставки)`
const L = "a-zа-яієґ0-9_'"

/** \b → granica słowa z cyrylicą, \w → litera łacińska lub ukraińska. */
const ua = (src: string) =>
  new RegExp(src.replace(/\\b/g, `(?:(?<![${L}])(?=[${L}])|(?<=[${L}])(?![${L}]))`).replace(/\\w/g, `[${L}]`))

/**
 * Słowa poleceń (tekst po normalizeText: małe litery, bez polskich znaków, ł → l).
 * Wartości (stanowisko, miejsce pracy) czytamy z oryginalnego tekstu w tych samych miejscach.
 */
export const LEX = {
  /** „przygotuj / wygeneruj / zrób … umowę | aneks” */
  intent: ua(
    String.raw`\b(підгот|склад|сформ|створ|згенер|зроб|оформ|напиш|потріб)\w*\b[^?\n]{0,60}?(догов[іо]р|угод|контракт)`,
  ),
  annex: ua(String.raw`\bдодатков\w* угод\w*|\bдодат(ок|ку|ком)\b`),
  employment: ua(String.raw`\bтрудов\w* догов[іо]р|\bтрудов\w* контракт|\bтд\b`),
  civil: ua(String.raw`\bцивільн\w*|\bцпд\b|\bцпх\b|\bнадання послуг|\bпідряд\w*`),
  /** Skan podpisanej umowy pracowniczej (dopisek przy pliku) – umowy leasingu itp. idą zwykłą drogą */
  scan: ua(
    String.raw`\bпідписан\w* (догов[іо]р|угод|контракт)|\b(догов[іо]р\w*|угод\w*) (вже )?підписан|\bтрудов\w* догов[іо]р|\bцивільно\w*-правов\w* догов|\bдодатков\w* угод|\bскан догов`,
  ),
  signedWord: ua(String.raw`\bпідписан`),
  startWords: ua(String.raw`\b(з|із|від|початок|дата початку|приступає)\s*$`),
  endWords: ua(String.raw`\b(по|до|кінець|закінчення)\s*$`),
  indefinite: ua(String.raw`\b(безстроков\w*|невизначен\w*|постійн\w*)`),
  trial: ua(String.raw`\b(випробув\w*)`),
  fixed: ua(String.raw`\b(строков\w*)\b`),
  salary: ua(String.raw`\b(зарплат\w*|заробітн\w* плат\w*|оклад\w*)\b`),
  rate: ua(String.raw`\b(ставк\w* за годину|погодинн\w*|оплат\w* за годину)\b`),
  rateSuffix: /(\d[\d ]*(?:[.,]\d{1,2})?)\s*(?:грн|uah)?\s*(?:\/\s*год|за годину|на годину)/,
  minimumRate: ua(String.raw`\b(мінімальн\w*)\b`),
  currency: /^\s*(грн|uah|гривень|гривні|гривня|до оподаткування)/,
  position: ua(String.raw`\b(на посаду|посад\w*|професі\w*|вид робіт)\b`),
  workplace: ua(String.raw`\b(місце роботи|робоче місце|місце виконання робіт)\b`),
  subject: ua(String.raw`\b(предмет\w*|завдання)\b`),
  pesel: ua(String.raw`\b(рнокпп|іпн|ідентифікаційн\w* код\w*|податков\w* номер\w*)\b`),
  address: ua(String.raw`\b(адрес\w*|місце проживання|проживає)\b`),
  fullTime: ua(String.raw`\b(повн\w* робоч\w* день|повн\w* ставк\w*|на повну ставку|повн\w* зайнят\w*)\b`),
  halfTime: ua(String.raw`\b(пів ставки|півставки|0[.,]5 ставки)\b`),
  fraction: ua(String.raw`\b(\d)\s*\/\s*(\d)\s*(ставк\w*)?`),
  workTimeWord: ua(String.raw`\b(ставк\w*|робоч\w* час\w*|робоч\w* день|неповн\w*)\b`),
  /** Pola, po których rozpoznajemy odpowiedź na pytanie MiSKi */
  answerHint: ua(
    String.raw`\b(посад|зарплат|оклад|ставк|робоч\w* (час|день)|місце|з \d|по \d|до \d|безстроков|рнокпп|адрес|угода діє)`,
  ),
}

/** Numer aneksu: „UoP 3/2026/A1”. */
export const annexNumber = (contractNumber: string, n: number) => `${contractNumber}/Д${n}`

/** Treść aneksu (gotowa, z danymi) w formacie szablonów (# tytuł, ## paragraf, [PODPISY]). */
export function annexBody(a: {
  number: string
  contractNumber: string
  contractDate: string
  kind: 'civil_law' | 'employment_contract'
  date: string
  place: string
  company: string
  companyAddress: string
  companyTaxId: string | null
  representative: string
  worker: string
  workerAddress: string
  effective: string
  changes: string[]
}) {
  const employment = a.kind === 'employment_contract'
  const firm = employment ? 'Роботодавець' : 'Замовник'
  const wrk = employment ? 'Працівник' : 'Виконавець'
  return `# Додаткова угода № ${a.number}
# до ${RT.kindGenitive[a.kind]} № ${a.contractNumber}${a.contractDate ? ` від ${a.contractDate}` : ''}

м. ${a.place || '……………………'}, ${a.date}

**${a.company}**, місцезнаходження: ${a.companyAddress || '……………………'}${a.companyTaxId ? `, код ЄДРПОУ ${a.companyTaxId}` : ''}, в особі ${a.representative || '……………………'} (далі – **${firm}**),
та **${a.worker}**, місце проживання: ${a.workerAddress || '……………………'} (далі – **${wrk}**).

## 1
Сторони домовилися, що з **${a.effective}** договір змінюється так:
${a.changes.map((c, i) => `${i + 1}. ${c}`).join('\n')}

## 2
1. Інші умови договору залишаються без змін.
2. Угоду складено у двох примірниках, по одному для кожної сторони.

[PODPISY: Підпис ${employment ? 'Працівника' : 'Виконавця'} | Підпис ${employment ? 'Роботодавця' : 'Замовника'}]`
}

/** Opisy zmian w aneksie (kolejne punkty § 1). */
export const annexChangeText = {
  position: (v: string) => `Посада (вид робіт): **${v}**.`,
  salary: (v: string) => `Оклад становить **${v}** на місяць до оподаткування.`,
  hourly_rate: (v: string) => `Оплата становить **${v}** за годину.`,
  work_time: (v: string) => `Режим роботи: **${v}**.`,
  workplace: (v: string) => `Місце роботи: ${v}.`,
  end: (v: string | null) => (v ? `Договір діє до **${v}**.` : 'Договір є **безстроковим**.'),
}

/** Przypomnienia o brakujących podpisanych umowach (co 7 dni, dzwonek + e-mail + WhatsApp, historia). */
export const SR = {
  everyDays: 7,
  cardTitle: (n: number) => `Відсутні підписані договори: ${n}`,
  cardHelp:
    'Коли договір має статус „На підписання” або „Підписаний, немає скану”, програма нагадує кожні 7 днів (уперше через 7 днів після підготовки договору) у дзвіночку, e-mail і WhatsApp особам із правом „Кадри та зарплата”, доки ви не завантажите скан підписаного договору або не виберете „Не стежити за підписом”.',
  lastReminder: 'Останнє нагадування',
  nextReminder: 'Наступне нагадування',
  never: 'ще не надсилалося',
  colPerson: 'Особа',
  colState: 'Стан',
  colSince: 'Очікує з',
  colLast: 'Останнє',
  colNext: 'Наступне',
  colCount: 'Надіслано',
  stateToSign: 'На підписання',
  stateSigned: 'Підписаний, немає скану',
  remindNow: 'Нагадати зараз',
  remindAll: 'Нагадати про всі зараз',
  remindConfirm: (n: number) =>
    `Надіслати зараз нагадування ${n === 1 ? 'про цей договір' : `про договори: ${n}`} (дзвіночок, e-mail, WhatsApp)? Наступне автоматичне прийде через 7 днів.`,
  sent: (n: number) => `Нагадування надіслано (договорів: ${n}).`,
  tooSoon: 'Нагадування про цей договір щойно надіслано – спробуйте за кілька хвилин.',
  nothingSent: 'Не надіслано – жоден із вибраних договорів не очікує підпису.',
  history: 'Історія нагадувань',
  historyEmpty: 'Нагадувань ще не надсилали.',
  kind: {
    auto: 'Автоматичне',
    manual: 'Ручне',
    cancelled: 'Стеження за підписом вимкнено',
    done: 'Скан завантажено – нагадування завершено',
  } as Record<string, string>,
  channels: (c: { bell?: boolean; email?: number; whatsapp?: number; queued?: number }) =>
    [
      c.bell ? 'дзвіночок' : '',
      c.email ? `e-mail (${c.email})` : '',
      c.whatsapp ? `WhatsApp (${c.whatsapp})` : '',
      c.queued ? `WhatsApp у черзі (${c.queued})` : '',
    ]
      .filter(Boolean)
      .join(', ') || '—',
  by: (name: string) => `надіслав(ла): ${name}`,
  showPending: 'Показати лише очікувані',
  showAll: 'Показати всі',
  notifTitle: (n: number) => (n === 1 ? 'Бракує підписаного договору' : `Бракує підписаних договорів: ${n}`),
  message: (names: string[], company: string) =>
    (names.length === 1
      ? `Нагадую, що досі бракує підписаного договору працівника ${names[0]} у компанії ${company}`
      : `Нагадую, що досі бракує підписаних договорів працівників: ${names.join(', ')} у компанії ${company}`) +
    (company.endsWith('.') ? '' : '.'),
  whatsappTail: (n: number) =>
    n === 1
      ? 'Можете надіслати фото або скан документа прямо сюди.'
      : 'Можете надіслати фото або скан кожного договору прямо сюди (бажано з ім’ям і прізвищем в описі).',
  panelTail:
    'Завантажте скан підписаного договору в Кадри → Договори або надішліть фото MiSKA у WhatsApp. Наступне нагадування через 7 днів.',
  emailButton: 'Відкрити договори',
  photoReading:
    '📄 Отримала файл. Перевіряю, чи це відсутній підписаний договір, і за хвилину напишу, куди його зберегла.',
}

/**
 * Види трудового договору в реєстрі: з випробуванням, строковий, безстроковий.
 * КЗпП не має числового ліміту строкових договорів: строковий укладають лише тоді, коли трудові відносини
 * не можна встановити на невизначений строк (ст. 23); якщо після закінчення строку працівник далі працює,
 * договір вважається продовженим на невизначений строк (ст. 39¹). Випробування – до 3 місяців (ст. 27).
 */
export const KT = {
  limit: {
    maxMonths: null as number | null,
    maxCount: null as number | null,
    countTrial: false,
    resetGapDays: null as number | null,
    repeatNeedsReason: true,
  },
  kindLabel: 'Вид договору',
  kindShort: { trial: 'з випробуванням', fixed: 'строковий', indefinite: 'безстроковий' },
  trialHint:
    'Випробування – до 3 місяців (для робітників – до 1 місяця, ст. 27 КЗпП). Перед закінченням прийде нагадування і підказка наступного договору.',
  fixedHint: 'Строковий: вкажіть дату закінчення. Укладається, лише коли є підстава (ст. 23 КЗпП).',
  indefiniteHint: 'Безстроковий: без дати закінчення.',
  trialTooLong: 'Випробування може тривати не більше 3 місяців',
  usage: (u: { count: number; months: number }) =>
    `строкових договорів поспіль: ${u.count}, разом ${String(u.months).replace('.', ',')} міс.`,
  overLimit: (u: { count: number; months: number; overCount: boolean; overMonths: boolean }) =>
    `Строкових договорів поспіль: ${u.count}. Без підстави зі ст. 23 КЗпП такий договір вважається укладеним на невизначений строк.`,
  next: {
    after_trial: 'Випробування закінчується. Наступний договір: строковий або безстроковий.',
    fixed_left: (_u: { leftCount: number | null; leftMonths: number | null }) =>
      'Договір закінчується. Наступний: безстроковий або строковий (якщо є підстава, ст. 23 КЗпП).',
    limit_reached:
      'Строковий договір закінчується. Якщо працівник працюватиме далі, договір вважається продовженим на невизначений строк (ст. 39¹ КЗпП). Наступний строковий – лише якщо є підстава (ст. 23).',
    prepare: (kind: string) => `Підготувати: ${kind}`,
    created: 'Проєкт наступного договору збережено в реєстрі – перевірте дані й затвердьте до підпису.',
  },
}
