/** Teksty ekranu „Sprzedaż internetowa” (wersja PL). Inne wersje krajowe tłumaczą tylko ten plik. */
import { APP_LOCALE, HOME_CURRENCY, SIMPLE_VAT_RATES } from '@/lib/country'
export const UI = {
  locale: 'uk-UA',
  currency: 'UAH',
  vatRates: ['20', '14', '7', '0', 'bez'],
  fileProviders: [
    { id: 'liqpay', name: 'LiqPay' },
    { id: 'wayforpay', name: 'WayForPay' },
    { id: 'paypal', name: 'PayPal' },
    { id: 'p24', name: 'Przelewy24' },
  ],
  providerNames: {
    paypal: 'PayPal',
    p24: 'Przelewy24',
    af: 'Allegro Finance',
    af_p24: 'Allegro Finance',
    prom: 'Prom.ua',
    rozetka: 'Rozetka',
    liqpay: 'LiqPay',
    wayforpay: 'WayForPay',
  } as Record<string, string>,
  back: 'Інтеграції',
  title: 'Продаж через інтернет (Prom.ua, Rozetka)',
  intro:
    'Замовлення з Prom.ua і Rozetka, рахунки до них, оплати покупців через LiqPay, WayForPay і PayPal, комісії та зведені виплати на рахунок – повʼязані між собою, з випискою і зі складом (собівартість продажу методом FIFO). Наприкінці місяця – звіт для бухгалтера.',
  tabs: {
    connections: 'Підключення',
    orders: 'Замовлення',
    ops: 'Розрахунки',
    fifo: 'Собівартість продажу (FIFO)',
    report: 'Звіт для бухгалтера',
  },
  from: 'Від',
  to: 'До',
  month: 'Місяць',
  refresh: 'Оновити',
  syncAll: 'Завантажити зараз',
  noConnections:
    'Ta firma nie jest jeszcze połączona z Allegro. Kliknij „Połącz z Allegro” i zaloguj się kontem sprzedawcy tej firmy – potem „Pobierz teraz”.',
  synced: (o: number, p: number) => `Завантажено: ${o} замовлень, ${p} нових операцій`,
  linkedInfo: (l: { ordersToInvoices: number; payments: number; payoutsOnStatement: number }) =>
    [
      l.ordersToInvoices && `${l.ordersToInvoices} замовлень повʼязано з рахунками`,
      l.payments && `${l.payments} оплат привʼязано до рахунків`,
      l.payoutsOnStatement && `${l.payoutsOnStatement} виплат повʼязано з випискою`,
    ]
      .filter(Boolean)
      .join(', '),
  // Połączenia
  sandbox: 'тестовий акаунт',
  onlyAdmin: 'Підключення додає власник або адміністратор фірми.',
  paypalCard: 'PayPal',
  paypalDesc:
    'Автоматично: на developer.paypal.com → «Apps & Credentials» → «Live» створіть застосунок з дозволом «Transaction search» і вставте Client ID і Secret. Або завантажте звіт активності у вкладці «Розрахунки».',
  paypalSave: 'Зберегти й підключити PayPal',
  clientId: 'Client ID',
  secret: 'Secret',
  fileCard: 'Звіти з файлу',
  fileDesc:
    'LiqPay (кабінет → Платежі / Звіти → експорт CSV або Excel), WayForPay (кабінет → Звіти → Транзакції → експорт) і PayPal (Reports → Activity → CSV) завантажуєте у вкладці «Розрахунки». Накладений платіж Нової пошти поки не підтримується.',
  connected: 'Підключено',
  lastSync: 'Останнє завантаження',
  never: 'ще ні',
  syncFrom: 'Завантажувати від',
  vatRate: 'Ставка ПДВ у рахунках із замовлень',
  invoiceFor: 'Рахунки із замовлень',
  invoiceForAll: 'до всіх замовлень',
  invoiceForRequired: 'лише для фірм (з ЄДРПОУ)',
  save: 'Зберегти',
  saved: 'Збережено',
  disconnect: 'Відʼєднати',
  disconnectConfirm: 'Відʼєднати? Завантажені замовлення й операції залишаться в MiSK.',
  syncOne: 'Завантажити',
  // Zamówienia
  ordersEmpty:
    'У цьому періоді немає замовлень. Підключіть Prom.ua або Rozetka у вкладці «Підключення» чи натисніть «Завантажити зараз».',
  colDate: 'Дата',
  colOrder: 'Замовлення',
  colBuyer: 'Покупець',
  colAmount: 'Сума',
  colPayment: 'Оплата',
  colInvoice: 'Рахунок',
  wantsInvoice: 'фірма',
  noInvoice: 'без рахунку',
  draft: 'чернетка',
  matched: 'привʼязаний',
  ignored: 'пропущено',
  filterAll: 'Усі',
  filterNoInvoice: 'Без рахунку',
  filterWantsInvoice: 'Фірми',
  selected: (n: number) => `Позначено: ${n}`,
  makeDrafts: 'Створити чернетки рахунків',
  issueInvoices: 'Виставити рахунки',
  issueConfirm: (n: number) => `Виставити ${n} рахунків? Вони отримають наступні номери.`,
  issueResult: (r: {
    created: number
    issued: number
    needsReview: string[]
    errors: { order: string; error: string }[]
  }) =>
    [
      `Створено ${r.created} рахунків`,
      r.issued ? `виставлено ${r.issued}` : '',
      r.needsReview.length
        ? `${r.needsReview.length} чернеток на перевірку (сума позицій ≠ сума замовлення, напр. знижка)`
        : '',
      r.errors.length ? `${r.errors.length} помилок: ${r.errors[0].error}` : '',
    ]
      .filter(Boolean)
      .join(', '),
  skip: 'Пропустити',
  unskip: 'Повернути',
  unlink: 'Відʼєднати рахунок',
  statTotal: 'Продаж',
  statOrders: 'Замовлення',
  statNoInvoice: 'Без рахунку',
  statWants: 'Фірми без рахунку',
  // Rozliczenia
  opsEmpty: 'У цьому періоді немає операцій.',
  upload: 'Завантажити звіт',
  provider: 'Оператор',
  uploaded: (r: { inserted: number; duplicates: number; skippedRows: number }) =>
    [
      `Додано ${r.inserted} операцій`,
      r.duplicates ? `${r.duplicates} вже були (без дублів)` : '',
      r.skippedRows ? `${r.skippedRows} рядків пропущено (незавершені або без суми)` : '',
    ]
      .filter(Boolean)
      .join(', '),
  kind: {
    payment: 'Оплата',
    refund: 'Повернення',
    fee: 'Комісія / збір',
    payout: 'Виплата на рахунок',
    other: 'Інше',
  } as Record<string, string>,
  colKind: 'Вид',
  colWho: 'Від кого / опис',
  colLink: 'Привʼязка',
  onStatement: (d: string) => `переказ ${d}`,
  waitingStatement: 'чекає на виписку',
  inPayout: 'у виплаті',
  waitingPayout: 'чекає на виплату',
  noInvoiceOp: 'без рахунку',
  statPayments: 'Оплати покупців',
  statRefunds: 'Повернення',
  statFees: 'Комісії та збори',
  statPayouts: 'Виплати на рахунок',
  filterPayments: 'Оплати',
  filterUnmatched: 'Без рахунку',
  filterPayouts: 'Виплати',
  filterFees: 'Комісії',
  // FIFO
  fifoIntro:
    'Кожен виставлений рахунок списує товар зі складу від найстарішої поставки (FIFO). Собівартість продажу – це ціни закупівлі з цих поставок. Поставки надходять на склад з вхідних рахунків (Рахунки → Склад).',
  scan: 'Списати продаж зі складу',
  scanSince: 'Рахунки продажу від',
  scanned: (r: { scanned: number; moves: number; unmatched: number }) =>
    `Переглянуто ${r.scanned} рахунків, записано ${r.moves} видач${r.unmatched ? `, ${r.unmatched} позицій чекають на вибір товару` : ''}`,
  cogs: 'Собівартість проданого товару',
  stockValue: 'Вартість складу (FIFO) на кінець періоду',
  otherIssues: 'Інші видачі (напр. на обʼєкти)',
  shortages: 'Продаж понад залишок',
  unmatchedTitle: 'Який це товар на складі?',
  unmatchedDesc:
    'Ці позиції рахунків продажу мають іншу назву, ніж у поставках. Вкажіть товар один раз – MiSK запамʼятає назву (і артикул з майданчика) та далі списуватиме сам.',
  pickItem: 'Виберіть товар…',
  notStock: 'Це не товар зі складу',
  paired: (n: number) => `Запамʼятовано. Списано ${n} позицій.`,
  colItem: 'Товар',
  colSold: 'Продано',
  colCogs: 'Собівартість',
  colStock: 'Залишок',
  colValue: 'Вартість',
  // Raport
  reportIntro:
    'Підсумок місяця для закриття: продаж, розрахунки з операторами, собівартість і залишок складу та перелік того, що треба перевірити.',
  download: 'Завантажити CSV (Excel)',
  checks: 'Перевірити перед закриттям місяця',
  allOk: 'Усе сходиться.',
  rOrders: 'Замовлення',
  rWithInvoice: 'з рахунком',
  rWithout: 'без рахунку',
  rProvider: 'Оператор',
  rPayments: 'Оплати',
  rRefunds: 'Повернення',
  rFees: 'Комісії та збори',
  rPayouts: 'Виплати',
  rOnStatement: 'у виписці',
  loading: 'Завантаження…',
  selectCompany: 'Виберіть фірму.',
  noVat: 'без ПДВ',
  taxIdLabel: 'ЄДРПОУ / РНОКПП',
  promCard: 'Prom.ua',
  promDesc:
    'Замовлення завантажуються самі кожні 3 години. У кабінеті Prom.ua: Налаштування → Керування API → створіть токен з доступом до замовлень і вставте його нижче.',
  promToken: 'API-токен Prom.ua',
  promSave: 'Зберегти й підключити Prom.ua',
  rozetkaCard: 'Rozetka',
  rozetkaDesc:
    'Замовлення завантажуються самі кожні 3 години через Seller API Rozetka. Вкажіть логін і пароль кабінету продавця (зберігаються зашифровано; можна створити окремого користувача кабінету).',
  rozetkaLogin: 'Логін кабінету продавця',
  rozetkaPassword: 'Пароль',
  rozetkaSave: 'Зберегти й підключити Rozetka',
}
