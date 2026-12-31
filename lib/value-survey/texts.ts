import { APP_LOCALE } from '@/lib/country'

/**
 * MISK-006 – teksty ankiety wartości w języku tej wersji (PL) i waluta kraju.
 * W wersjach SK i UA ten plik ma teksty po słowacku / ukraińsku i walutę EUR / UAH.
 */

export const SURVEY_TEXTS = {
  currency: 'UAH',
  currencyLabel: 'грн',
  locale: 'uk-UA',
  /** Przypomnienie przed pytaniami. */
  intro: {
    title: 'Допоможіть нам покращити MiSK',
    lead: 'Ви користуєтеся MiSK уже понад 5 годин. Перш ніж поставити кілька запитань, нагадуємо, що MiSK – це не лише програма для рахунків і документів. Вона також містить:',
    points: [
      'двосторонній зв’язок із бухгалтером (повідомлення, WhatsApp, e-mail – в обидва боки),',
      'ваш доступ до бухгалтера: запитання, завдання і відповіді в одному місці,',
      'доступ бухгалтера до ваших документів і листування без окремого надсилання файлів.',
    ],
    disclaimer:
      'Відповіді мають виключно статистичний характер. Це не пропозиція і не зобов’язання щодо купівлі – ви нічого не замовляєте і ні за що не платите.',
    start: 'Перейти до питань',
    later: 'Пізніше',
  },
  questions: {
    industry: 'Чим займається ваша фірма?',
    industryHint: 'Ми не знаємо галузі вашої фірми (немає коду КВЕД), а результати порівнюємо за галузями.',
    q1: '1. Як ви оцінюєте застосунок за шкалою від 1 до 10?',
    q1Low: 'дуже погано',
    q1High: 'відмінно',
    q2: '2. Як ви оцінюєте окремі модулі, якими користувалися?',
    q2Hint: 'Шкала 1–5. Модуль, яким ви не користувалися, пропустіть.',
    q2Used: 'Модулі, якими ви користувалися найчастіше, вгорі.',
    q2Skip: 'Пропустити',
    q3: '3. Які функції для вас найцінніші?',
    q3Hint: 'Позначте будь-яку кількість.',
    q3Other: 'Щось інше (необов’язково)',
    q4: '4. Скільки гіпотетично ви були б готові платити щомісяця за такий застосунок?',
    q5: '5. Скільки ви були б готові платити щомісяця за застосунок разом із бухгалтерським обслуговуванням?',
    priceHint: 'Впишіть власну суму на місяць. Поле можна залишити порожнім.',
    priceUnknown: 'Важко сказати',
    q6: '6. Чого вам бракує в поточній версії?',
    q7: '7. Якби ми могли створити для вас будь-який модуль чи функцію, що б це було?',
    textPlaceholder: 'Напишіть своїми словами…',
  },
  submit: 'Надіслати відповіді',
  sending: 'Надсилання…',
  back: 'Назад',
  next: 'Далі',
  thanks: 'Дякуємо! Ваші відповіді допоможуть нам розвивати MiSK.',
  errors: {
    score: 'Позначте оцінку застосунку від 1 до 10.',
    already: 'Цю анкету вже заповнено.',
    notAvailable: 'Анкета недоступна для цього облікового запису.',
    generic: 'Не вдалося зберегти відповіді. Спробуйте ще раз.',
  },
  /** Moduły do pytania 2 (adresy paneli = jak liczy aktywność). */
  modules: [
    {
      key: 'invoices',
      label: 'Рахунки і продажі',
      paths: [
        '/invoices',
        '/invoices/sales',
        '/invoices/new',
        '/invoices/recurring',
        '/invoices/price-list',
        '/invoices/noty',
      ],
    },
    {
      key: 'documents',
      label: 'Документи і витрати',
      paths: [
        '/invoices/cost',
        '/invoices/import',
        '/client/documents',
        '/all-documents',
        '/documents',
        '/approvals',
        '/archive',
      ],
    },
    { key: 'bank', label: 'Банківські виписки', paths: ['/invoices/bank'] },
    {
      key: 'taxes',
      label: 'Податки, ПДВ і ЄСВ',
      paths: ['/client/taxes', '/tax-obligations', '/invoices/vat', '/taxes', '/rozliczenie', '/client/settlements'],
    },
    { key: 'reports', label: 'Панель клієнта і звіти', paths: ['/client', '/client/reports', '/finance'] },
    {
      key: 'sales_tools',
      label: 'Пропозиції, проєкти, накладні і склад',
      paths: [
        '/invoices/offers',
        '/invoices/projects',
        '/invoices/wz',
        '/invoices/wz-od-dostawcow',
        '/invoices/warehouse',
      ],
    },
    { key: 'hr', label: 'Кадри і зарплата', paths: ['/hr'] },
    {
      key: 'communication',
      label: 'Повідомлення і WhatsApp з бухгалтером',
      paths: ['/messages', '/whatsapp', '/client/my-accountants', '/client/notifications'],
    },
    { key: 'miska', label: 'MiSKA – AI-асистентка', paths: ['/si-msk', '/ai-center'] },
    {
      key: 'assets',
      label: 'Страхування, авто і лізинг',
      paths: ['/client/insurance', '/client/vehicles', '/insurance', '/vehicles', '/leases'],
    },
  ],
  /** Funkcjonalności do pytania 3. */
  features: [
    { key: 'accountant_chat', label: 'Двосторонній зв’язок із бухгалтером' },
    { key: 'accountant_docs', label: 'Доступ бухгалтера до моїх документів' },
    { key: 'invoicing', label: 'Виставлення рахунків' },
    { key: 'import', label: 'Імпорт рахунків і документів без ручного введення' },
    { key: 'ai_documents', label: 'Розпізнавання документів і фото за допомогою AI' },
    { key: 'whatsapp_email', label: 'Надсилання документів через WhatsApp і e-mail' },
    { key: 'taxes_deadlines', label: 'Суми податків і ЄСВ та нагадування про терміни' },
    { key: 'bank', label: 'Зіставлення платежів із виписки' },
    { key: 'miska', label: 'MiSKA – відповіді на запитання' },
    { key: 'hr', label: 'Кадри і зарплата' },
    { key: 'reports', label: 'Звіти і стан фірми в реальному часі' },
    { key: 'sales_tools', label: 'Пропозиції, проєкти і склад' },
  ],
  /** Branże (klucze jak lib/invoicing/industry-categories.ts → industryForPkd). */
  industries: [
    { key: 'budowlanka', label: 'Будівництво, ремонт і оздоблення' },
    { key: 'handel', label: 'Торгівля (магазин, опт, інтернет)' },
    { key: 'sklep_spozywczy', label: 'Продуктовий магазин' },
    { key: 'produkcja_spozywcza', label: 'Пекарня, кондитерська, виробництво харчів' },
    { key: 'produkcja', label: 'Виробництво' },
    { key: 'gastronomia', label: 'Ресторани і кафе' },
    { key: 'hotelarstwo', label: 'Готель, хостел, короткострокова оренда' },
    { key: 'serwis_aut', label: 'СТО або автомийка' },
    { key: 'transport', label: 'Транспорт і логістика' },
    { key: 'it', label: 'IT і програмне забезпечення' },
    { key: 'turystyka', label: 'Туризм' },
    { key: 'uslugi_profesjonalne', label: 'Послуги для бізнесу (консалтинг, проєктування, навчання)' },
    { key: 'uroda_zdrowie', label: 'Краса і здоров’я' },
    { key: 'nieruchomosci', label: 'Нерухомість' },
    { key: 'rolnictwo', label: 'Сільське господарство і садівництво' },
    { key: 'inna', label: 'Інша діяльність' },
  ],
  admin: {
    unknownIndustry: 'Галузь невідома',
    otherGroup: 'Інші пропозиції',
  },
}

/** Kwota z walutą kraju, np. „120 zł”. */
export function surveyMoney(n: number | null | undefined): string {
  if (n === null || n === undefined) return '–'
  return `${n.toLocaleString(SURVEY_TEXTS.locale, { maximumFractionDigits: 2 })} ${SURVEY_TEXTS.currencyLabel}`
}
