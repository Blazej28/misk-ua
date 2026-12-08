/**
 * Sprzedaż zagraniczna – część zależna od kraju wersji (MiSK Україна).
 * Wspólna logika jest w foreign-trade.ts (identyczna w PL, SK i UA); tu tylko kraj, waluta,
 * źródło kursu, stawki dla rodzajów transakcji i teksty (po ukraińsku; adnotacje tłumaczone na wydruku przez bilingual.ts).
 * Ukraina nie jest w UE: brak WDT, usług art. 44 dyrektywy i odwrotnego obciążenia w sprzedaży;
 * VIES tylko do sprawdzenia nabywcy z UE (eksport / usługa dla nierezydenta), nie dla nabywców krajowych.
 * Podstawa: Податковий кодекс України – ст. 195 (експорт 0%), п. 186.3 ст. 186 (місце постачання послуг),
 * п. 188.1 ст. 188 (курс НБУ).
 */

export const FT_HOME_COUNTRY = 'UA'
export const FT_HOME_CURRENCY = 'UAH'
/** Kraj wersji poza UE: każdy nabywca zagraniczny = nierezydent (eksport / послуги нерезиденту). */
export const FT_HOME_IN_EU = false

/** Źródło kursu walut dla faktur tej wersji. */
export const FT_RATE_SOURCE = {
  code: 'nbu',
  short: 'NBU',
  rule: 'Офіційний курс НБУ на дату виникнення податкового зобовʼязання (п. 188.1 ст. 188 ПКУ).',
  correctionRule: 'Коригування валютного рахунку: курс і валюта як у первинному рахунку.',
}

/** Stawki (kody z vat.ts) właściwe dla rodzaju transakcji, gdy spełnione są warunki. W UA brak WDT i odwrotnego obciążenia. */
export const FT_SPECIAL_RATES: Record<'wdt' | 'export' | 'services_eu' | 'services_non_eu' | 'domestic_rc', readonly string[]> = {
  wdt: [],
  export: ['0 EX'],
  services_eu: [],
  services_non_eu: ['np I'],
  domestic_rc: [],
}

/** Kody stawek, których nie wolno ustawić tylko dlatego, że nabywca jest z zagranicy. */
export const FT_ZERO_LIKE = ['0 WDT', '0 EX', 'np I', 'np II', 'oo']

/** Teksty ekranu (редактор, повідомлення) – українською. */
export const FT_T = {
  types: {
    domestic: 'Продаж в Україні',
    wdt: 'Постачання товарів у ЄС (не застосовується)',
    export: 'Експорт товарів (ст. 195 ПКУ)',
    services_eu: 'Послуга для компанії з ЄС (не застосовується)',
    services_non_eu: 'Послуга нерезиденту (п. 186.3 ПКУ)',
    domestic_rc: 'Податок сплачує покупець (не застосовується)',
  },
  hints: {
    domestic: 'Ставки ПДВ України (20%, 14%, 7%) або без ПДВ для неплатника.',
    wdt: 'В Україні немає внутрішньоспільнотного постачання – для покупця з ЄС виберіть «Експорт товарів».',
    export: 'Ставка 0% лише за умови вивезення товару за межі митної території України (митна декларація).',
    services_eu: 'Для покупця з ЄС виберіть «Послуга нерезиденту».',
    services_non_eu: '«Не обʼєкт ПДВ» – місце постачання послуги за межами України. Винятки (нерухомість, перевезення, послуги, фактично надані в Україні) – оподатковуються в Україні.',
    domestic_rc: 'Не застосовується в Україні.',
  },
  chooseType: 'Виберіть вид операції (експорт товарів або послуга нерезиденту). Ставки 0% і «не обʼєкт ПДВ» не встановлюються автоматично.',
  rateNeedsType: (rate: string, type: string) => `Ставка «${rate}» підходить лише для виду операції: ${type}`,
  wdtBuyerEu: 'В Україні немає внутрішньоспільнотного постачання – виберіть «Експорт товарів»',
  wdtVatId: 'В Україні немає внутрішньоспільнотного постачання – виберіть «Експорт товарів»',
  exportOutsideEu: 'Експорт: покупець має бути нерезидентом (країна інша, ніж Україна)',
  servicesEuBuyer: 'Для покупця з ЄС виберіть «Послуга нерезиденту»',
  servicesNonEuBuyer: 'Послуга нерезиденту: країна покупця має бути іншою, ніж Україна',
  domesticForeignRates: 'Покупець з-за кордону, а ставки українські – перевірте, чи це не експорт або послуга нерезиденту.',
  needsConfirmation: 'Вид операції має підтвердити бухгалтер або особа з правом «Податки, розрахунки та звітність».',
  reasonWdtDocs: 'Внутрішньоспільнотне постачання в Україні не застосовується.',
  reasonExportDocs: 'Експорт 0%: підтвердіть, що товар вивезено за межі митної території України (митна декларація, ст. 195 ПКУ).',
  reasonServicesEu: 'Для покупця з ЄС використовуйте «Послуга нерезиденту».',
  reasonServicesNonEu: 'Послуга нерезиденту: підтвердіть, що місце постачання за межами України (п. 186.3 ПКУ) і це не виняток (нерухомість, перевезення, послуги, фактично надані в Україні).',
  reasonVies: 'VAT-номер покупця з ЄС не підтверджено у VIES (перевірте кнопкою «Перевірити у VIES»).',
  reasonMixedKinds: 'У рахунку є і товари, і послуги з прайсу – перевірте, чи вид операції підходить для кожної позиції.',
  reasonKindConflict: (type: string) => `Позиції з прайсу не підходять для виду «${type}» (товар ↔ послуга).`,
  reasonNotSuggested: (chosen: string, suggested: string) => `Вибрано «${chosen}», а дані покупця і позицій вказують на «${suggested}».`,
  reasonMixedRates: 'В одному рахунку нерезиденту є ставки 0% / «не обʼєкт» і українські ставки.',
  reasonNoBuyerId: 'Покупець-нерезидент без ідентифікаційного номера – це може бути фізична особа (тоді місце постачання послуги може бути в Україні).',
  reasonNpI: 'Ставка «не обʼєкт ПДВ» в операції, що не є послугою нерезиденту – підтвердіть місце постачання.',
}

/** Napisy panelu „Продаж нерезидентам” w edytorze faktury. */
export const FT_UI = {
  errNotFound: 'Рахунок не знайдено',
  errIssued: 'Вид операції підтверджується до виставлення рахунку',
  errVatId: 'Невірний VAT-номер ЄС',
  notifyNoType: 'вид операції не вибрано',
  notifyTitle: (buyer: string | null) => `Рахунок на підтвердження: ${buyer ?? 'покупець-нерезидент'}`,
  notifyType: (type: string) => `Вид операції: ${type}.`,
  notifyOpen: 'Відкрийте чернетку, перевірте і позначте «Підтверджую вид операції».',
  title: 'Продаж нерезидентам і вид операції',
  description: 'Ставки 0% і «не обʼєкт ПДВ» не встановлюються автоматично. Виберіть вид операції – ми перевіримо ставки, дані покупця і примітки в рахунку.',
  typeLabel: 'Вид операції',
  choose: '— виберіть —',
  suggested: (t: string) => `Підказка за даними покупця і позицій: ${t}`,
  useSuggested: 'Використати підказку',
  noSuggestion: 'За даними не можна однозначно визначити вид (наприклад, товари й послуги разом або позиції не з прайсу) – виберіть самі.',
  vies: 'Перевірити у VIES',
  viesValid: (name: string | null, id: string | null) => `VIES: номер дійсний${name ? ` – ${name}` : ''}${id ? ` (№ консультації ${id})` : ''}`,
  viesInvalid: 'VIES: номер НЕДІЙСНИЙ – перевірте VAT-номер покупця з ЄС.',
  viesUnavailable: (e: string | null) => `VIES тимчасово недоступний${e ? ` (${e})` : ''} – спробуйте пізніше.`,
  viesChecked: (d: string) => `перевірено ${d}`,
  needsConfirmation: 'Цей вид операції потребує підтвердження бухгалтером:',
  confirmLabel: 'Підтверджую вид операції (бухгалтер / уповноважена особа)',
  confirmed: 'Вид операції підтверджено',
  request: 'Зберегти й попросити бухгалтера підтвердити',
  requested: 'Бухгалтера попрошено підтвердити',
  cannotConfirm: 'Рахунок можна виставити після підтвердження бухгалтером або особою з правом «Податки, розрахунки та звітність».',
  rateSource: { nbu: 'Курс НБУ', nbp: 'Курс НБУ', manual: 'Курс введено вручну', original: 'Курс первинного рахунку' } as Record<string, string>,
  annotations: 'Примітки в рахунку:',
  fxTitle: 'Валютні розрахунки – курсові різниці',
  fxRule: 'Оплата перерахована за офіційним курсом НБУ на дату оплати, заборгованість – за курсом рахунку (П(С)БО 21).',
  fxInvoiceRate: 'Курс рахунку',
  fxPayment: 'Оплата',
  fxPaymentRate: 'Курс на дату оплати',
  fxDiff: 'Курсова різниця',
  fxTotal: 'Усього реалізовані курсові різниці',
  fxPositive: 'позитивна (дохід)',
  fxNegative: 'негативна (витрати)',
  fxNone: 'Оплат немає – курсові різниці виникнуть при оплаті.',
  fxMissing: 'Для частини оплат не вдалося отримати курс – спробуйте пізніше.',
  correctionRate: 'Коригування: курс і валюта як у первинному рахунку.',
}

/** Примітки в рахунку (ключ = український текст; переклади EN/DE/CS у bilingual.ts). */
export const FT_ANNOTATIONS = {
  wdt: 'Постачання товарів нерезиденту',
  export: 'Експорт товарів – ставка ПДВ 0% (пп. 195.1.1 ст. 195 ПКУ)',
  services_eu: 'Послуга нерезиденту – не є обʼєктом оподаткування ПДВ в Україні (п. 186.3 ст. 186 ПКУ)',
  services_non_eu: 'Послуга нерезиденту – не є обʼєктом оподаткування ПДВ в Україні (п. 186.3 ст. 186 ПКУ)',
  reverse: 'Податок сплачує покупець',
} as const
