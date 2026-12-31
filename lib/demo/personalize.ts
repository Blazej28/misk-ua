import type { ModuleKey } from '@/lib/modules'

/**
 * „Spersonalizuj demo”: z opisu potrzeb wybieramy funkcje, które program już ma
 * (moduł włącza się w demo), a te, których nie ma, pokazujemy jako „stworzymy dla Ciebie”.
 * Plik bez zależności serwerowych (UI i API). Słowa: ukraińskie i rosyjskie (\b w JS nie działa z cyrylicą).
 */

export interface Feature {
  id: string
  label: string
  /** Moduł programu, który trzeba włączyć (brak = funkcja zawsze dostępna) */
  module?: ModuleKey
  /** Strona programu z tą funkcją */
  href?: string
  re: RegExp
}

export const EXISTING_FEATURES: Feature[] = [
  {
    id: 'invoices',
    href: '/invoices',
    label: 'Рахунки, коригування і надсилання клієнтам',
    re: /рахун|рахунк|інвойс|коригув|продаж|счет|счёт/,
  },
  { id: 'purchases', label: 'Закупівлі та витрати', re: /закуп|витрат|постачальн|оптов|расход|поставщик/ },
  {
    id: 'bank',
    href: '/invoices/bank',
    label: 'Банківські виписки і зіставлення оплат',
    re: /банк|виписк|оплат|платіж|платеж|борг|долг|дебітор|простроч/,
  },
  {
    id: 'taxes',
    href: '/client/taxes',
    label: 'Податки: ПДВ, ЄСВ, єдиний податок і строки',
    re: /податк|пдв|єсв|єдин\S* подат|налог|ндс|есв|декларац|звітн/,
  },
  {
    id: 'documents',
    href: '/client/documents',
    label: 'Документи і фото чеків',
    re: /документ|скан|фото|чек|архів|архив/,
  },
  {
    id: 'cash',
    label: 'Продажі через касу (щоденні та місячні звіти)',
    re: /кас[аиуі](\s|$)|касов|рро|прро|виторг|выручк|z-звіт/,
  },
  {
    id: 'products',
    href: '/invoices/price-list',
    label: 'Прайс послуг і товарів',
    re: /прайс|послуг|услуг|товар|продукц/,
  },
  {
    id: 'recurring',
    href: '/invoices/recurring',
    label: 'Регулярні рахунки (абонплата)',
    module: 'recurring',
    re: /регулярн|абонплат|абонемент|щомісяч|ежемесяч|підписк|подписк|постійн\S* клієнт/,
  },
  {
    id: 'projects',
    href: '/invoices/projects',
    label: 'Проєкти, бюджети та обсяги робіт',
    module: 'projects',
    re: /проєкт|проект|бюджет|інвестиц|будів|строит|кошторис|смет|об.єкт/,
  },
  {
    id: 'warehouse',
    href: '/invoices/warehouse',
    label: 'Склад і залишки товарів',
    module: 'warehouse',
    re: /склад|залишк|остатк|запас|товар|інвентар|матеріал|материал/,
  },
  {
    id: 'offers',
    href: '/invoices/offers',
    label: 'Комерційні пропозиції та акти приймання',
    module: 'offers',
    re: /пропозиц|предложен|кошторис|смет|(^|\s)акт|протокол|приймання|vin/,
  },
  {
    id: 'hr',
    href: '/hr',
    label: 'Працівники, договори, облік часу і зарплата',
    module: 'hr',
    re: /працівн|працюв|найма|кадр|зарплат|договор|відпустк|отпуск|сотрудник|работник|бригад|годин|облік часу|табел/,
  },
  {
    id: 'reports',
    href: '/client/reports',
    label: 'Звіти: витрати, рентабельність, загальні витрати',
    module: 'reports',
    re: /звіт|отчет|отчёт|аналіз|анализ|аналітик|рентаб|прибут|прибыл|марж|статист/,
  },
  {
    id: 'insurance',
    href: '/client/insurance',
    label: 'Поліси з нагадуваннями про оплату',
    module: 'insurance',
    re: /поліс|полис|страху|страхов|осцпв|каско/,
  },
  {
    id: 'vehicles',
    href: '/client/vehicles',
    label: 'Авто: техогляди, поліси і витрати',
    module: 'vehicles',
    re: /авто|машин|транспорт|автопарк|техогляд|техосмотр|лізинг|лизинг|вантаж|(^|\s)бус/,
  },
  {
    id: 'bookings',
    href: '/wizyty',
    label: 'Візити і бронювання з нагадуваннями',
    module: 'bookings',
    re: /календар|бронюв|бронир|візит|визит|запис\S* (клієнт|на)|розклад/,
  },
  {
    id: 'passes',
    href: '/karnety',
    label: 'Абонементи і пакети послуг',
    module: 'passes',
    re: /абонемент|пакет\S* (процед|послуг|відвід)/,
  },
  {
    id: 'service_orders',
    href: '/zlecenia',
    label: 'Сервісні замовлення (картка ремонту)',
    module: 'service_orders',
    re: /майстерн|мастерск|(^|\s)сто(\s|$)|автосервіс|сервіс|ремонт (авто|техн|телеф)|механік|механик/,
  },
  {
    id: 'tire_storage',
    href: '/przechowalnia',
    label: 'Зберігання шин',
    module: 'tire_storage',
    re: /(^|\s)шин|шиномонтаж/,
  },
  {
    id: 'recipes',
    href: '/receptury',
    label: 'Рецептури і собівартість страви',
    module: 'recipes',
    re: /рецепт|ресторан|кафе|кав.ярн|пекарн|кондитер|кейтер|собівартіст/,
  },
  {
    id: 'rentals',
    href: '/najem',
    label: 'Оренда приміщень і розрахунок комунальних',
    module: 'rentals',
    re: /оренд|аренд|орендар|комунальн/,
  },
  {
    id: 'online_sales',
    label: 'Продажі на маркетплейсах: замовлення і розрахунки',
    re: /prom|rozetka|розетк|маркетплейс|marketplace/,
  },
  {
    id: 'miska',
    href: '/si-msk',
    label: 'MiSKa: асистентка, яка відповідає на питання про компанію',
    module: 'si_msk',
    re: /асистент|помічни|питан|(^|\s)(ші|ai)(\s|$)|штучн|чат|miska/,
  },
]

export interface MissingFeature {
  id: string
  label: string
  /** Krótka nazwa do menu */
  short: string
  /** Co ta funkcja będzie robić (strona „Napiszemy dla Ciebie”) */
  desc: string
  re: RegExp
  /** Program już to ma: nie proponujemy tego jako „napiszemy”, wpis zostaje dla starych zgłoszeń */
  exists?: true
}

/** Rzeczy, o które klienci pytają, a których program jeszcze nie ma: pokazujemy je jako „stworzymy dla Ciebie”. */
export const MISSING_FEATURES: MissingFeature[] = [
  {
    id: 'calendar',
    exists: true,
    short: 'Календар візитів',
    desc: 'Календар візитів з онлайн-записом: клієнт сам обирає час, а ви бачите розклад дня і після візиту одразу виставляєте рахунок.',
    label: 'Календар візитів і онлайн-запис',
    re: /календар|бронюв|візит|розклад/,
  },
  {
    id: 'reminders',
    exists: true,
    short: 'SMS про візит',
    desc: 'Автоматичне SMS або e-mail за день до візиту, з можливістю підтвердити чи скасувати час.',
    label: 'SMS і e-mail з нагадуванням про візит',
    re: /нагадув\S* (про )?візит|sms.*візит|візит.*sms/,
  },
  {
    id: 'shifts',
    short: 'Графік роботи',
    desc: 'Графік роботи на тиждень і місяць: зміни, чергування та відпустки в одному вікні, з годинами для зарплати.',
    label: 'Графік роботи і змін працівників',
    re: /графік|график|змін[аи] працівн|чергув/,
  },
  {
    id: 'commission',
    short: 'Відсотки від продажів',
    desc: 'Відсотки від продажів і послуг для кожного працівника, готові до додавання до виплати.',
    label: 'Відсотки працівників від продажів',
    re: /відсот\S* (від|працівн)|процент\S* от продаж|комісі|бонус\S* працівн/,
  },
  {
    id: 'loyalty',
    short: 'Програма лояльності',
    desc: 'Бали та знижки для постійних клієнтів, які нараховуються за кожної покупки.',
    label: 'Програма лояльності і бали для клієнтів',
    re: /лояльн|бал[иів]+ (для )?клієнт|бонусн\S* карт/,
  },
  {
    id: 'vouchers',
    short: 'Подарункові сертифікати',
    desc: 'Облік подарункових сертифікатів: продаж, номер, строк дії та використання, з правильним обліком ПДВ.',
    label: 'Облік подарункових сертифікатів',
    re: /сертифікат|сертификат|ваучер/,
  },
  {
    id: 'shop',
    short: 'Інтернет-магазин',
    desc: 'Інтернет-магазин, з’єднаний з програмою: замовлення, оплати й рахунки без переписування.',
    label: 'Інтернет-магазин і онлайн-замовлення',
    re: /інтернет.?магазин|интернет.?магазин|e-?commerce|woocommerce|хорошоп|онлайн.?замовл/,
  },
  {
    id: 'marketplace',
    exists: true,
    short: 'Маркетплейси',
    desc: 'Замовлення з маркетплейсів потрапляють у програму, а рахунки й залишки на складі оновлюються самі.',
    label: 'Інтеграція з маркетплейсами',
    re: /prom|rozetka|розетк|маркетплейс|marketplace|olx|amazon/,
  },
  {
    id: 'crm',
    short: 'CRM і воронка продажів',
    desc: 'Історія контактів з кожним клієнтом, воронка продажів і нагадування про наступний дзвінок.',
    label: 'CRM: воронка продажів та історія контактів',
    re: /crm|воронк|(^|\s)лід|історі\S* контакт/,
  },
  {
    id: 'transport',
    short: 'Транспортні замовлення і CMR',
    desc: 'Транспортні замовлення, документи CMR і ТТН, розрахунок маршрутів з кілометрами й витратами.',
    label: 'Транспортні замовлення, CMR і маршрути',
    re: /cmr|ттн|маршрут|експедир|экспедир/,
  },
  {
    id: 'tacho',
    short: 'Тахограф',
    desc: 'Зчитування даних тахографа і контроль часу керування водіїв.',
    label: 'Дані тахографа і час керування водіїв',
    re: /тахограф|час\S* керуван/,
  },
  {
    id: 'fx',
    exists: true,
    short: 'Рахунки у валюті',
    desc: 'Рахунки в євро та інших валютах з курсом НБУ і обліком курсових різниць.',
    label: 'Рахунки в EUR з курсом НБУ',
    re: /(^|\s)eur|євро|евро|валют|курс нбу/,
  },
  {
    id: 'gps',
    short: 'Мапа авто і бригад',
    desc: 'Мапа з розташуванням авто й бригад та історією поїздок.',
    label: 'Розташування авто і бригад на мапі',
    re: /gps|геолокац|на мапі|на карті|на карте|відстеж/,
  },
  {
    id: 'portal',
    short: 'Кабінет клієнта',
    desc: 'Кабінет для вашого клієнта: статус замовлення, документи й рахунки в одному місці.',
    label: 'Кабінет кінцевого клієнта (статус, документи)',
    re: /кабінет\S* клієнт|портал\S* клієнт|статус замовл/,
  },
  {
    id: 'workshops',
    short: 'Запис на майстер-класи',
    desc: 'Запис на майстер-класи, дегустації та події: список місць, передоплати й нагадування учасникам.',
    label: 'Запис на майстер-класи та події',
    re: /майстер.?клас|мастер.?класс|дегустац|(^|\s)поді[їя]|курс[иів]+(\s|$)|навчання|тренінг/,
  },
  {
    id: 'expiry',
    short: 'Строки придатності',
    desc: 'Партії товару зі строком придатності й попередження, перш ніж щось зіпсується.',
    label: 'Строки придатності й партії товару',
    re: /придатн|срок\S* годн|парті[їя] товар/,
  },
  {
    id: 'esign',
    short: 'Підпис на телефоні',
    desc: 'Підпис договорів та актів пальцем на телефоні чи планшеті, PDF одразу в документах.',
    label: 'Підпис договорів та актів на телефоні',
    re: /підпис(?!к)|подпис(?!к)/,
  },
]

export interface NeedsAnalysis {
  existing: Feature[]
  missing: MissingFeature[]
}

export function analyzeNeeds(text: string): NeedsAnalysis {
  const t = ` ${text.toLowerCase()} `
  return {
    existing: EXISTING_FEATURES.filter(f => f.re.test(t)),
    missing: MISSING_FEATURES.filter(f => !f.exists && f.re.test(t)),
  }
}

/** Moduły do włączenia dla wybranych funkcji (bez WhatsAppa: w demo i tak nic nie wysyła). */
export function modulesFor(featureIds: string[]): ModuleKey[] {
  const out = new Set<ModuleKey>()
  for (const f of EXISTING_FEATURES) if (featureIds.includes(f.id) && f.module) out.add(f.module)
  return [...out]
}

export const missingFeature = (id: string) => MISSING_FEATURES.find(f => f.id === id) ?? null
export const existingFeature = (id: string) => EXISTING_FEATURES.find(f => f.id === id) ?? null
export const isMissingId = (id: unknown): id is string =>
  typeof id === 'string' && MISSING_FEATURES.some(f => f.id === id)
