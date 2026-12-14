/**
 * Відрядження (UA) – розрахунок добових і звіт про використання коштів. Чисті функції, без бази.
 * Добові: кожен календарний день відрядження, включно з днями вибуття і прибуття (Постанова КМУ № 98).
 *   Неоподатковувана сума (ПКУ п.п. 170.9.1) у 2026 р.: по Україні 0,1 мінімальної зарплати на 1 січня = 864,70 грн,
 *   за кордоном 80 євро на день. Більше – можна, але надлишок оподатковується як дохід (ПДФО і військовий збір).
 * За кордоном: день вибуття – за нормою країни призначення, день прибуття в Україну – за нормою України.
 * Якщо харчування включено у вартість проживання чи проїзду, добові зменшуються: сніданок 15 %, обід і вечеря по 30 %.
 * Звіт (форма за наказом Мінфіну № 841) – до 5 банківських днів після повернення; невикористаний аванс повертається.
 */
import type { ItemTotals } from './docs-core'

const r2 = (n: number) => Math.round(n * 100) / 100

export const HOME = 'UA'
export const HOME_CURRENCY = 'UAH'
/** Неоподатковувані добові 2026: по Україні (грн) і за кордоном (EUR) */
export const DOMESTIC_LIMIT = 864.7
export const FOREIGN_LIMIT_EUR = 80

export interface Country {
  code: string
  name: string
}
export const COUNTRIES: Country[] = [
  { code: 'PL', name: 'Польща' },
  { code: 'DE', name: 'Німеччина' },
  { code: 'CZ', name: 'Чехія' },
  { code: 'SK', name: 'Словаччина' },
  { code: 'HU', name: 'Угорщина' },
  { code: 'RO', name: 'Румунія' },
  { code: 'MD', name: 'Молдова' },
  { code: 'AT', name: 'Австрія' },
  { code: 'NL', name: 'Нідерланди' },
  { code: 'BE', name: 'Бельгія' },
  { code: 'FR', name: 'Франція' },
  { code: 'IT', name: 'Італія' },
  { code: 'ES', name: 'Іспанія' },
  { code: 'PT', name: 'Португалія' },
  { code: 'GB', name: 'Велика Британія' },
  { code: 'IE', name: 'Ірландія' },
  { code: 'DK', name: 'Данія' },
  { code: 'SE', name: 'Швеція' },
  { code: 'NO', name: 'Норвегія' },
  { code: 'FI', name: 'Фінляндія' },
  { code: 'CH', name: 'Швейцарія' },
  { code: 'LT', name: 'Литва' },
  { code: 'LV', name: 'Латвія' },
  { code: 'EE', name: 'Естонія' },
  { code: 'BG', name: 'Болгарія' },
  { code: 'HR', name: 'Хорватія' },
  { code: 'GR', name: 'Греція' },
  { code: 'TR', name: 'Туреччина' },
  { code: 'GE', name: 'Грузія' },
  { code: 'AE', name: 'ОАЕ' },
  { code: 'US', name: 'США' },
  { code: 'CA', name: 'Канада' },
  { code: 'CN', name: 'Китай' },
  { code: 'JP', name: 'Японія' },
  { code: 'XX', name: 'Інша країна' },
]
export const countryOf = (code: string): Country | null => COUNTRIES.find(c => c.code === code) ?? null
export const countryName = (code: string) => (code === HOME ? 'Україна' : (countryOf(code)?.name ?? code))

export interface TripInput {
  /** 'YYYY-MM-DDTHH:mm' – вибуття і прибуття */
  start: string
  end: string
  /** 'UA' або код країни */
  country: string
  /** Добові по Україні, грн за день (порожньо = 864,70) */
  dailyUah?: number
  /** Добові за кордоном, EUR за день (порожньо = 80) */
  dailyEur?: number
  /** Курс НБУ EUR на дату видачі авансу / вибуття */
  rate?: number
  /** Кількість сніданків/обідів/вечер, включених у вартість проживання чи проїзду */
  meals?: { breakfast?: number; lunch?: number; dinner?: number }
  /** Проживання без прикріпленого документа, грн */
  hotelAmount?: number
  hotelNights?: number
  /** Інші витрати з документами, грн */
  otherCostsUah?: number
  /** Аванс, виданий перед відрядженням (грн) */
  advanceUah?: number
  docs?: ItemTotals
}

export interface TripResult {
  hours: number
  currency: string
  days: number
  foreignDays: number
  domesticDays: number
  dietGross: number
  mealReduction: number
  /** Добові разом, грн */
  diet: number
  /** У т. ч. понад неоподатковуваний ліміт (грн) – дохід працівника */
  taxableExcess: number
  hotel: number
  other: number
  docsEmployee: number
  companyPaid: number
  /** Витрати працівника до відшкодування разом (грн) */
  total: number
  /** Повна вартість відрядження для фірми (грн) */
  tripCost: number
  /** Доплатити працівнику (> 0) або працівник повертає залишок авансу (< 0) */
  toPay: number
  /** Останній день подання звіту (5 банківських днів після прибуття, без свят) */
  reportDue: string
  warnings: string[]
  lines: string[]
}

/** Календарні дні від вибуття до прибуття включно. */
export function calendarDays(start: string, end: string): number {
  const s = Date.parse(start.slice(0, 10) + 'T00:00:00Z')
  const e = Date.parse(end.slice(0, 10) + 'T00:00:00Z')
  return e >= s ? Math.round((e - s) / 86_400_000) + 1 : 0
}

/** + n робочих днів (пн–пт; святкові дні в Україні під час воєнного стану не переносяться). */
export function addWorkdays(day: string, n: number): string {
  const d = new Date(day.slice(0, 10) + 'T12:00:00Z')
  let left = n
  while (left > 0) {
    d.setUTCDate(d.getUTCDate() + 1)
    const w = d.getUTCDay()
    if (w !== 0 && w !== 6) left--
  }
  return d.toISOString().slice(0, 10)
}

export function settleTrip(i: TripInput): TripResult {
  const warnings: string[] = []
  const lines: string[] = []
  const foreign = i.country !== HOME
  const hours = Math.max(0, r2((Date.parse(i.end + ':00Z') - Date.parse(i.start + ':00Z')) / 3_600_000))
  if (!(hours > 0)) warnings.push('Прибуття має бути пізніше за вибуття')
  const days = hours > 0 ? calendarDays(i.start, i.end) : 0
  const dailyUah = Number(i.dailyUah) > 0 ? Number(i.dailyUah) : DOMESTIC_LIMIT
  const dailyEur = Number(i.dailyEur) > 0 ? Number(i.dailyEur) : FOREIGN_LIMIT_EUR
  const rate = foreign ? Number(i.rate) || 0 : 0
  // за кордоном: усі дні за нормою країни, крім дня прибуття в Україну (одноденне – за нормою країни)
  const foreignDays = foreign ? (days > 1 ? days - 1 : days) : 0
  const domesticDays = days - foreignDays
  if (foreign && !rate) warnings.push('Вкажіть курс НБУ EUR, щоб перерахувати добові в гривні')
  const foreignUah = r2(foreignDays * dailyEur * rate)
  const domesticUah = r2(domesticDays * dailyUah)
  const dietGross = r2(foreignUah + domesticUah)
  if (foreignDays) lines.push(`${foreignDays} дн. за кордоном × ${dailyEur} EUR × ${rate || '?'} = ${foreignUah} грн`)
  if (domesticDays) lines.push(`${domesticDays} дн. по Україні × ${dailyUah} грн = ${domesticUah} грн`)

  const m = i.meals ?? {}
  const perDay = foreign && rate ? dailyEur * rate : dailyUah
  const mealReduction = Math.min(
    dietGross,
    r2(((m.breakfast ?? 0) * 0.15 + (m.lunch ?? 0) * 0.3 + (m.dinner ?? 0) * 0.3) * perDay),
  )
  const diet = r2(dietGross - mealReduction)
  if (mealReduction) lines.push(`Харчування, включене у вартість: −${mealReduction} грн`)

  const limitUah = r2(foreignDays * FOREIGN_LIMIT_EUR * rate + domesticDays * DOMESTIC_LIMIT)
  const taxableExcess = Math.max(0, r2(diet - limitUah))
  if (taxableExcess)
    warnings.push(
      `Добові понад неоподатковуваний ліміт (${DOMESTIC_LIMIT} грн по Україні, ${FOREIGN_LIMIT_EUR} EUR за кордоном): ${taxableExcess} грн – це дохід працівника, утримайте ПДФО і військовий збір`,
    )

  const hotel = r2(Math.max(0, i.hotelAmount ?? 0))
  if (hotel) lines.push(`Проживання (без прикріпленого документа): ${hotel} грн`)
  const other = r2(Math.max(0, i.otherCostsUah ?? 0))
  const docsEmployee = r2(i.docs?.employee ?? 0)
  const companyPaid = r2(i.docs?.company ?? 0)
  if (docsEmployee) lines.push(`Документи, оплачені працівником (квитки, готелі, проїзд): ${docsEmployee} грн`)
  if (companyPaid) lines.push(`Оплачено фірмою (не відшкодовується працівнику): ${companyPaid} грн`)
  if (i.docs?.hotelCount && hotel)
    warnings.push('До відрядження прикріплено готель і ще вписано проживання вручну – перевірте, чи не враховано двічі')

  const total = r2(diet + hotel + other + docsEmployee)
  const tripCost = r2(total + companyPaid)
  const toPay = r2(total - (Number(i.advanceUah) || 0))
  const reportDue = i.end ? addWorkdays(i.end, 5) : ''
  return {
    hours,
    currency: HOME_CURRENCY,
    days,
    foreignDays,
    domesticDays,
    dietGross,
    mealReduction,
    diet,
    taxableExcess,
    hotel,
    other,
    docsEmployee,
    companyPaid,
    total,
    tripCost,
    toPay,
    reportDue,
    warnings,
    lines,
  }
}
