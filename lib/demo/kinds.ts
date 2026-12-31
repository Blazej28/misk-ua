import type { ModuleKey } from '@/lib/modules'

/**
 * Dema dla nowych osób („Wypróbuj demo”). Moduł bez zależności serwerowych,
 * używany przez stronę /demo, baner demo i serwer.
 */
export type DemoKind = 'budowlana' | 'auto' | 'kwiaciarnia' | 'salon' | 'transport' | 'turystyka' | 'biuro' | UaDemoKind
/** MiSK Україна: dema firm ukraińskich (dane w lib/country/ua/demo-data.ts). */
export type UaDemoKind = 'fop2' | 'fop3' | 'tov'

/** Rodzaje demo, które są jedną firmą z własnym zestawem danych (biuro rachunkowe to kilka takich firm). */
export type DemoCompanyKind = Exclude<DemoKind, 'biuro'>

/**
 * Dema do wyboru. MiSK Україна: tylko dema ukraińskie (ФОП 2 групи, ФОП 3 групи з ПДВ, ТОВ на загальній системі)
 * i бухгалтерське бюро z tymi trzema klientami. Dema polskie zostają w kodzie (łatwiejsze przenoszenie poprawek z PL),
 * ale nie da się ich wybrać.
 */
export const DEMO_KINDS: DemoKind[] = ['fop2', 'fop3', 'tov', 'biuro']

/**
 * Demo biura rachunkowego: osoba wchodzi jako księgowa (rola „Księgowa” w firmach klientów, Panel księgowej 2.0)
 * i widzi kilka fikcyjnych firm-klientów o różnych formach opodatkowania.
 */
export const OFFICE_CLIENTS: {
  kind: DemoCompanyKind
  override?: { tax_form: string; accounting_records: string; ryczalt_rate?: number }
}[] = [{ kind: 'tov' }, { kind: 'fop3' }, { kind: 'fop2' }]

export interface DemoKindInfo {
  kind: DemoKind
  title: string
  companyName: string
  short: string
  shows: string[]
  /** Moduły wyłączone w tym demo (menu dopasowane do branży) */
  disabledModules: ModuleKey[]
  /** Demo dla księgowej: wejście w Panel księgowej z kilkoma firmami-klientami */
  accountant?: boolean
  /** MiSK Україна: teksty karty po rosyjsku i angielsku (title/short/shows wyżej są po ukraińsku) */
  tr?: Partial<Record<'ru' | 'en', { title: string; short: string; shows: string[] }>>
}
/** Teksty karty demo w języku interfejsu (uk = podstawowe pola). */
export function demoKindText(kind: DemoKind, lang: string): { title: string; short: string; shows: string[] } {
  const info = DEMO_INFO[kind]
  const t = lang === 'ru' || lang === 'en' ? info.tr?.[lang] : undefined
  return t ?? { title: info.title, short: info.short, shows: info.shows }
}

export const DEMO_INFO: Record<DemoKind, DemoKindInfo> = {
  budowlana: {
    kind: 'budowlana',
    title: 'Firma budowlana',
    companyName: 'Budmar Demo sp. z o.o.',
    short: 'Ремонт і оздоблення: проєкти, субпідрядники, склад матеріалів, бригади.',
    shows: [
      'Рахунки продажу і закупівлі за останні місяці',
      'Проєкти з бюджетом і гарантійними утриманнями',
      'Банківська виписка зі зіставленими оплатами',
      'Склад матеріалів і прайс послуг',
      'Пропозиції для клієнтів',
      'Працівники, договори і зарплатна відомість',
      'Поліси відповідальності компанії, техніки та авто з нагадуваннями',
    ],
    disabledModules: ['whatsapp'],
  },
  auto: {
    kind: 'auto',
    title: 'Myjnia i oklejanie aut',
    companyName: 'AutoBlask Demo sp. z o.o.',
    short: 'Мийка, детейлінг, плівки PPF і зміна кольору. Пропозиція з авто клієнта і протокол із фото.',
    shows: [
      'Oferta z numerem rejestracyjnym i VIN auta',
      'Протокол приймання авто з фото до і після',
      'Історія авто: 6 авто клієнтів з мийками, плівкою PPF, обробкою днища, шумоізоляцією, ремонтами і фото',
      'Працівники, які надсилають фото авто у WhatsApp без акаунта в програмі',
      'Прайс послуг: мийка, детейлінг, обклеювання',
      'Продажі через касовий апарат за мийку (місячні та добові звіти)',
      'Magazyn folii i chemii',
      'Рахунки, банківська виписка, податки',
      'Поліс відповідальності компанії і службове авто з полісом',
    ],
    disabledModules: ['projects', 'reports', 'recurring', 'whatsapp'],
  },
  kwiaciarnia: {
    kind: 'kwiaciarnia',
    title: 'Kwiaciarnia',
    companyName: 'Квіткова крамниця Демо Ганна Зеленська',
    short: 'Букети, весільне та корпоративне оформлення, квіткові підписки для офісів, доставка.',
    shows: [
      'Продажі через касовий апарат (місячні та добові звіти) і рахунки для компаній',
      'Пропозиція на оформлення весілля або події',
      'Регулярні рахунки за квіткову підписку для офісів',
      'Склад зрізаних квітів, вазонів і аксесуарів',
      'Закупівлі в оптовиків і банківська виписка',
      'Флористки і кур’єр за договорами',
      'Поліси відповідальності та приміщення, фургон із полісом',
    ],
    disabledModules: ['projects', 'reports', 'whatsapp'],
  },
  salon: {
    kind: 'salon',
    title: 'Salon beauty i fryzjer',
    companyName: 'Studio Urody Demo Kamila Nowicka',
    short: 'Перукар, манікюр і косметологія. Касовий апарат, абонементи й сертифікати, косметика на продаж.',
    shows: [
      'Продажі через касовий апарат (послуги і косметика)',
      'Абонементи і подарункові сертифікати, також для компаній',
      'Склад косметики для процедур і на продаж',
      'Пропозиція весільного пакета (зачіска і макіяж)',
      'Рахунки для готелю за процедури гостей',
      'Майстрині за договорами і зарплатна відомість',
      'Поліс відповідальності, обладнання салону, авто з полісом',
    ],
    disabledModules: ['projects', 'reports', 'whatsapp'],
  },
  transport: {
    kind: 'transport',
    title: 'Firma transportowa',
    companyName: 'TransRoad Demo sp. z o.o.',
    short:
      'Перевезення країною автопоїздами і бусом. Автопарк із техоглядами, страхування перевізника, пальне і платні дороги.',
    shows: [
      'Автопарк: 2 тягачі й бус зі строками техоглядів',
      'Поліси авто і страхування перевізника з нагадуваннями',
      'Рахунки за експедиторські замовлення з довгим строком оплати',
      'Koszty: paliwo z kart flotowych, e-myto, serwis, opony',
      'Водії за договорами, виплати і добові у виписці',
      'Пропозиція на постійне обслуговування маршруту',
      'Magazyn: AdBlue, oleje, pasy transportowe',
    ],
    disabledModules: ['projects', 'whatsapp'],
  },
  turystyka: {
    kind: 'turystyka',
    title: 'Туристичне агентство',
    companyName: 'Туристична агенція «Сонячний шлях» Демо Марта Вишневська',
    short: 'Туристичний агент (КВЕД 79.11): тури, комісія від туроператорів, корпоративні та шкільні поїздки.',
    shows: [
      'Kategorie kosztów dobrane automatycznie z kodu PKD 79.11.A',
      'Рахунки за комісію від туроператорів',
      'Корпоративний виїзд і шкільна екскурсія з пропозицією',
      'Оплати клієнтів за тури і перекази операторам у виписці',
      'Koszty: system rezerwacyjny, katalogi, najem biura',
      'Gwarancja turystyczna i OC agenta z terminami',
      'Працівники агентства за договорами і зарплатна відомість',
    ],
    disabledModules: ['projects', 'whatsapp'],
  },
  biuro: {
    kind: 'biuro',
    title: 'Бухгалтерське бюро',
    companyName: 'Бухгалтерське бюро «Баланс Плюс»',
    short:
      'Ви входите як бухгалтер: Панель бюро з 3 клієнтами (ФОП 2 групи, ФОП 3 групи з ПДВ, ТОВ) та їхніми документами.',
    shows: [
      'Панель бюро: усі клієнти і що потребує уваги',
      '3 клієнти: кондитерська (ФОП 2 гр.), кондиціонери (ФОП 3 гр. з ПДВ), ремонтна ТОВ',
      'Податки клієнтів з термінами сплати за календарем',
      'Документи закупівель до перевірки в кожного клієнта',
      'Банківські виписки, кадри та зарплата клієнтів',
      'Ліміти доходу груп ФОП',
    ],
    tr: {
      ru: {
        title: 'Бухгалтерское бюро',
        short:
          'Вы входите как бухгалтер: Панель бюро с 3 клиентами (ФЛП 2 группы, ФЛП 3 группы с НДС, ООО) и их документами.',
        shows: [
          'Панель бюро: все клиенты и что требует внимания',
          '3 клиента: кондитерская (ФЛП 2 гр.), кондиционеры (ФЛП 3 гр. с НДС), ремонтное ООО',
          'Налоги клиентов со сроками уплаты по календарю',
          'Документы закупок на проверку у каждого клиента',
          'Банковские выписки, кадры и зарплата клиентов',
          'Лимиты дохода групп ФЛП',
        ],
      },
      en: {
        title: 'Accounting firm',
        short:
          'You log in as the accountant: the firm panel with 3 clients (FOP group 2, FOP group 3 with VAT, an LLC) and their documents.',
        shows: [
          'Firm panel: all clients and what needs attention',
          '3 clients: pastry shop (FOP group 2), air conditioning (FOP group 3 with VAT), renovation LLC',
          'Client taxes with payment deadlines from the calendar',
          'Purchase documents to review for each client',
          'Bank statements, HR and payroll of clients',
          'FOP group income limits',
        ],
      },
    },
    disabledModules: ['whatsapp'],
    accountant: true,
  },
  fop2: {
    kind: 'fop2',
    title: 'ФОП 2 групи',
    companyName: 'ФОП Коваленко Олена Петрівна',
    short: 'Кондитерська у Львові: торти й десерти для кав’ярень і на замовлення. Єдиний податок, без ПДВ.',
    shows: [
      'Рахунки без ПДВ для кав’ярень і замовників тортів',
      'Календар податків: єдиний податок і військовий збір до 20 числа, ЄСВ за квартал',
      'Ліміт доходу 2 групи і скільки ще можна заробити цього року',
      'Закупівлі борошна, вершків, упаковки та оренда цеху',
      'Банківська виписка з оплатами та податками',
      'Кондитерка на трудовому договорі: зарплата, ПДФО, ВЗ, ЄСВ',
      'Авто для доставки з полісом ОСЦПВ',
    ],
    tr: {
      ru: {
        title: 'ФЛП 2 группы',
        short: 'Кондитерская во Львове: торты и десерты для кофеен и на заказ. Единый налог, без НДС.',
        shows: [
          'Счета без НДС для кофеен и заказчиков тортов',
          'Налоговый календарь: единый налог и военный сбор до 20 числа, ЕСВ за квартал',
          'Лимит дохода 2 группы и сколько ещё можно заработать в этом году',
          'Закупки муки, сливок, упаковки и аренда цеха',
          'Банковская выписка с оплатами и налогами',
          'Кондитер по трудовому договору: зарплата, НДФЛ, ВС, ЕСВ',
          'Авто для доставки с полисом ОСАГО',
        ],
      },
      en: {
        title: 'Sole trader (FOP), group 2',
        short: 'A pastry shop in Lviv: cakes and desserts for cafés and to order. Single tax, not VAT-registered.',
        shows: [
          'Виробничі замовлення і контракти з витратами на матеріали та випробування',
          'Картки виробів із серійним номером: партії матеріалів, контроль, комплект документів',
          'Замовлення постачальникам із затвердженням і порівнянням з накладною та рахунком',
          'Невідповідності та рекламації: від клієнтів, до постачальників, у транспорті',
          'Рахунки закупівлі на затвердження: сталь, комплектуючі, гази, фарби',
          'Склад листового металу, насосів і комплектуючих із мінімальними залишками',
          'Oferty z kompletem dokumentów zbiornika (atesty 3.1, deklaracja, PL/EN)',
          'Договори компанії зі строками: оренда цеху, сервіс кранів, постачання сталі',
          'Зварники, контролер якості, комірник за договорами і зарплатна відомість',
          'OC za produkt (gwarancja 8 lat), polisa maszyn i cargo, auto z HDS',
        ],
      },
    },
    disabledModules: ['whatsapp', 'cash_register', 'legalization', 'site_workers', 'site_protocols', 'retention'],
  },
  fop3: {
    kind: 'fop3',
    title: 'ФОП 3 групи з ПДВ',
    companyName: 'ФОП Бондаренко Андрій Вікторович',
    short: 'Продаж і монтаж кондиціонерів у Києві. Єдиний податок 3% + ПДВ 20%, квартальна декларація.',
    shows: [
      'Рахунки з ПДВ 20% для ТОВ і рахунки для людей',
      'Календар: ПДВ щомісяця, єдиний податок 3% і ВЗ 1% за квартал, ЄСВ',
      'Склад кондиціонерів, мідної труби і фреону',
      'Комерційні пропозиції на монтаж',
      'Закупівлі в постачальників з ПДВ і виписка банку',
      'Монтажник за цивільно-правовим договором',
      'Службовий бус з полісом і відповідальність перед клієнтами',
    ],
    tr: {
      ru: {
        title: 'ФЛП 3 группы с НДС',
        short: 'Продажа и монтаж кондиционеров в Киеве. Единый налог 3% + НДС 20%, квартальная декларация.',
        shows: [
          'Счета с НДС 20% для ООО и счета для частных лиц',
          'Календарь: НДС ежемесячно, единый налог 3% и ВС 1% за квартал, ЕСВ',
          'Склад кондиционеров, медной трубы и фреона',
          'Коммерческие предложения на монтаж',
          'Закупки у поставщиков с НДС и выписка банка',
          'Монтажник по гражданско-правовому договору',
          'Служебный бус с полисом и ответственность перед клиентами',
        ],
      },
      en: {
        title: 'Sole trader (FOP), group 3, VAT-registered',
        short: 'Sale and installation of air conditioners in Kyiv. 3% single tax + 20% VAT, quarterly return.',
        shows: [
          'Invoices with 20% VAT for companies and invoices for individuals',
          'Calendar: monthly VAT, quarterly 3% single tax and 1% military levy, ESV',
          'Stock of air conditioners, copper pipe and refrigerant',
          'Installation quotes',
          'Purchases from VAT-registered suppliers and bank statement',
          'Installer on a civil-law contract',
          'Company van with insurance and liability cover',
        ],
      },
    },
    disabledModules: [
      'projects',
      'whatsapp',
      'cash_register',
      'legalization',
      'site_workers',
      'site_protocols',
      'tire_storage',
      'bookings',
      'recurring',
    ],
  },
  tov: {
    kind: 'tov',
    title: 'ТОВ на загальній системі',
    companyName: 'ТОВ «БудМайстер Дніпро»',
    short: 'Ремонт офісів і квартир у Дніпрі: об’єкти з бюджетом, працівники, платник ПДВ, податок на прибуток 18%.',
    shows: [
      'Об’єкти з бюджетом і гарантійним утриманням',
      'Рахунки з ПДВ 20% для замовників',
      'Календар: ПДВ, ПДФО і ВЗ із зарплати, ЄСВ',
      'Закупівлі матеріалів і банківська виписка',
      'Склад матеріалів і прайс робіт',
      'Працівники на трудових договорах і відомість зарплати',
      'Автомобілі, поліси ОСЦПВ і страхування відповідальності',
    ],
    tr: {
      ru: {
        title: 'ООО на общей системе',
        short: 'Ремонт офисов и квартир в Днепре: объекты с бюджетом, работники, плательщик НДС, налог на прибыль 18%.',
        shows: [
          'Объекты с бюджетом и гарантийным удержанием',
          'Счета с НДС 20% для заказчиков',
          'Календарь: НДС, НДФЛ и ВС с зарплаты, ЕСВ',
          'Закупки материалов и банковская выписка',
          'Склад материалов и прайс работ',
          'Работники по трудовым договорам и ведомость зарплаты',
          'Автомобили, полисы ОСАГО и страхование ответственности',
        ],
      },
      en: {
        title: 'LLC (TOV), general tax system',
        short:
          'Office and flat renovation in Dnipro: projects with budgets, employees, VAT-registered, 18% corporate tax.',
        shows: [
          'Projects with budgets and retention',
          'Invoices with 20% VAT for clients',
          'Calendar: VAT, PIT and military levy on salaries, ESV',
          'Material purchases and bank statement',
          'Material stock and price list',
          'Employees on employment contracts and payroll',
          'Vehicles, motor liability policies and liability insurance',
        ],
      },
    },
    disabledModules: ['whatsapp', 'cash_register', 'legalization'],
  },
}

export function isDemoKind(v: unknown): v is DemoKind {
  return typeof v === 'string' && (DEMO_KINDS as string[]).includes(v)
}

/** Rodzaj demo z własnym zestawem danych jednej firmy (wszystkie poza biurem rachunkowym). */
export function isDemoCompanyKind(v: unknown): v is DemoCompanyKind {
  return isDemoKind(v) && v !== 'biuro'
}

/** Moduły dla produkcji: włączone tylko w demo firmy produkcyjnej. */
export const PRODUCTION_MODULES: ModuleKey[] = ['product_cards', 'purchase_orders', 'nonconformities']

/** Po tylu dniach bez wejścia firma demo jest usuwana (dane leada zostają). */
export const DEMO_TTL_DAYS = 7

/** Komunikat, gdy w demo ktoś próbuje coś wysłać na zewnątrz. */
/** KSeF i bank w demo: ekrany do obejrzenia, bez prawdziwego łączenia, plików z certyfikatem i generowania tokenów. */
export const DEMO_KSEF_BANK_MESSAGE =
  'Це демо-версія: підключення до банку тут лише для перегляду. У демо ми не входимо в банк і не завантажуємо сертифікати; дані вже завантажено (вигадані).'

export const DEMO_BLOCKED_MESSAGE =
  'Це демоверсія: нічого насправді не надіслано (e-mail, SMS і WhatsApp у демо вимкнені).'
