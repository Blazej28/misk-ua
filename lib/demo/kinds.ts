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
export const OFFICE_CLIENTS: { kind: DemoCompanyKind; override?: { tax_form: string; accounting_records: string; ryczalt_rate?: number } }[] = [
  { kind: 'tov' },
  { kind: 'fop3' },
  { kind: 'fop2' },
]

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
}

export const DEMO_INFO: Record<DemoKind, DemoKindInfo> = {
  budowlana: {
    kind: 'budowlana',
    title: 'Firma budowlana',
    companyName: 'Budmar Demo sp. z o.o.',
    short: 'Remonty i wykończenia: projekty, podwykonawcy, magazyn materiałów, ekipy.',
    shows: [
      'Faktury sprzedaży i zakupu z ostatnich miesięcy',
      'Projekty z budżetem i kaucjami',
      'Wyciąg bankowy z dopasowanymi płatnościami',
      'Magazyn materiałów i cennik usług',
      'Oferty dla klientów',
      'Pracownicy, umowy i lista płac',
      'Polisy OC firmy, sprzętu i aut z przypomnieniami',
    ],
    disabledModules: ['whatsapp'],
  },
  auto: {
    kind: 'auto',
    title: 'Myjnia i oklejanie aut',
    companyName: 'AutoBlask Demo sp. z o.o.',
    short: 'Mycie, detailing, folie PPF i zmiana koloru. Oferta z autem klienta i protokół ze zdjęciami.',
    shows: [
      'Oferta z numerem rejestracyjnym i VIN auta',
      'Protokół odbioru auta ze zdjęciami przed i po',
      'Cennik usług: mycie, detailing, oklejanie',
      'Sprzedaż z kasy fiskalnej za mycie (raporty miesięczne i dobowe)',
      'Magazyn folii i chemii',
      'Faktury, wyciąg bankowy, podatki',
      'Polisa OC firmy i auto firmowe z polisą',
    ],
    disabledModules: ['projects', 'reports', 'recurring', 'whatsapp'],
  },
  kwiaciarnia: {
    kind: 'kwiaciarnia',
    title: 'Kwiaciarnia',
    companyName: 'Kwiaciarnia Demo Anna Zielińska',
    short: 'Bukiety, dekoracje ślubne i firmowe, abonamenty na kwiaty do biur, dostawy.',
    shows: [
      'Sprzedaż z kasy fiskalnej (raporty miesięczne i dobowe) i faktury dla firm',
      'Oferta na dekorację ślubu lub eventu',
      'Faktury cykliczne za abonament kwiatowy dla biur',
      'Magazyn kwiatów ciętych, doniczek i akcesoriów',
      'Zakupy od hurtowni i wyciąg bankowy',
      'Florystki i dostawca na umowach',
      'Polisy OC i lokalu, auto dostawcze z polisą',
    ],
    disabledModules: ['projects', 'reports', 'whatsapp'],
  },
  salon: {
    kind: 'salon',
    title: 'Salon beauty i fryzjer',
    companyName: 'Studio Urody Demo Kamila Nowicka',
    short: 'Fryzjer, paznokcie i kosmetyka. Kasa fiskalna, karnety i bony, kosmetyki na sprzedaż.',
    shows: [
      'Sprzedaż z kasy fiskalnej (usługi 8%, kosmetyki 23%)',
      'Karnety i bony podarunkowe, także dla firm',
      'Magazyn kosmetyków do zabiegów i na sprzedaż',
      'Oferta pakietu ślubnego (włosy i makijaż)',
      'Faktury dla hotelu za zabiegi gości',
      'Stylistki na umowach i lista płac',
      'Polisa OC zabiegów, wyposażenie salonu, auto z polisą',
    ],
    disabledModules: ['projects', 'reports', 'whatsapp'],
  },
  transport: {
    kind: 'transport',
    title: 'Firma transportowa',
    companyName: 'TransRoad Demo sp. z o.o.',
    short: 'Przewozy krajowe zestawami i busem. Flota z przeglądami, OCP przewoźnika, paliwo i myto.',
    shows: [
      'Flota: 2 ciągniki i bus z terminami przeglądów',
      'Polisy OC/AC aut i OCP przewoźnika z przypomnieniami',
      'Faktury za zlecenia spedycyjne z długim terminem płatności',
      'Koszty: paliwo z kart flotowych, e-myto, serwis, opony',
      'Kierowcy na umowach, wypłaty i diety na wyciągu',
      'Oferta na stałą obsługę trasy',
      'Magazyn: AdBlue, oleje, pasy transportowe',
    ],
    disabledModules: ['projects', 'whatsapp'],
  },
  turystyka: {
    kind: 'turystyka',
    title: 'Biuro podróży',
    companyName: 'Biuro Podróży Słoneczny Szlak Demo Marta Wiśniewska',
    short: 'Agent turystyczny (PKD 79.11.A): wycieczki, prowizje od touroperatorów, wyjazdy firmowe i szkolne.',
    shows: [
      'Kategorie kosztów dobrane automatycznie z kodu PKD 79.11.A',
      'Faktury za prowizje od organizatorów turystyki',
      'Wyjazd integracyjny dla firmy i wycieczka szkolna z ofertą',
      'Wpłaty klientów za wycieczki i przelewy do organizatorów na wyciągu',
      'Koszty: system rezerwacyjny, katalogi, najem biura',
      'Gwarancja turystyczna i OC agenta z terminami',
      'Pracownicy biura na umowach i lista płac',
    ],
    disabledModules: ['projects', 'whatsapp'],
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
    disabledModules: ['projects', 'reports', 'whatsapp', 'cash_register', 'legalization', 'site_workers', 'site_protocols', 'retention'],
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
    disabledModules: ['projects', 'whatsapp', 'cash_register', 'legalization', 'site_workers', 'site_protocols', 'retention', 'recurring'],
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
    disabledModules: ['whatsapp', 'cash_register', 'legalization'],
  },
  biuro: {
    kind: 'biuro',
    title: 'Бухгалтерське бюро',
    companyName: 'Бухгалтерське бюро «Баланс Плюс»',
    short: 'Ви входите як бухгалтер: Панель бюро з 3 клієнтами (ФОП 2 групи, ФОП 3 групи з ПДВ, ТОВ) та їхніми документами.',
    shows: [
      'Панель бюро: усі клієнти і що потребує уваги',
      '3 клієнти: кондитерська (ФОП 2 гр.), кондиціонери (ФОП 3 гр. з ПДВ), ремонтна ТОВ',
      'Податки клієнтів з термінами сплати за календарем',
      'Документи закупівель до перевірки в кожного клієнта',
      'Банківські виписки, кадри та зарплата клієнтів',
      'Ліміти доходу груп ФОП',
    ],
    disabledModules: ['whatsapp'],
    accountant: true,
  },
}

export function isDemoKind(v: unknown): v is DemoKind {
  return typeof v === 'string' && (DEMO_KINDS as string[]).includes(v)
}

/** Rodzaj demo z własnym zestawem danych jednej firmy (wszystkie poza biurem rachunkowym). */
export function isDemoCompanyKind(v: unknown): v is DemoCompanyKind {
  return isDemoKind(v) && v !== 'biuro'
}

/** Po tylu dniach bez wejścia firma demo jest usuwana (dane leada zostają). */
export const DEMO_TTL_DAYS = 14

/** Komunikat, gdy w demo ktoś próbuje coś wysłać na zewnątrz. */
export const DEMO_BLOCKED_MESSAGE = 'Це демоверсія: нічого насправді не надіслано (e-mail, SMS і WhatsApp у демо вимкнені).'
