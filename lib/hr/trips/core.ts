/**
 * Delegacje (podróże służbowe) – rozliczenie diet, noclegów i ryczałtów. Czyste funkcje, bez bazy.
 * Podstawa: rozporządzenie MPiPS z 29.01.2013 w sprawie należności przysługujących pracownikowi z tytułu podróży służbowej
 * (zmiana od 1.01.2023: dieta krajowa 45 zł; stawki zagraniczne – załącznik, zmiany z 2022 r.).
 * Diety i zwroty w tych granicach są zwolnione z PIT (art. 21 ust. 1 pkt 16 lit. a) i ze składek ZUS.
 */
import { STATUTORY_RATE, type RateClass } from '@/lib/vehicles/mileage'

/** Dieta krajowa za dobę (od 1.01.2023, bez zmian w 2026 r.). */
export const DOMESTIC_DIET = 45

export interface Country {
  code: string
  name: string
  currency: string
  diet: number
  hotel: number
}

/** Najczęstsze kraje delegacji: dieta i limit noclegu z załącznika do rozporządzenia (stan 2026). */
export const COUNTRIES: Country[] = [
  { code: 'DE', name: 'Niemcy', currency: 'EUR', diet: 49, hotel: 170 },
  { code: 'CZ', name: 'Czechy', currency: 'EUR', diet: 41, hotel: 120 },
  { code: 'SK', name: 'Słowacja', currency: 'EUR', diet: 47, hotel: 132 },
  { code: 'AT', name: 'Austria', currency: 'EUR', diet: 57, hotel: 150 },
  { code: 'NL', name: 'Holandia', currency: 'EUR', diet: 50, hotel: 150 },
  { code: 'BE', name: 'Belgia', currency: 'EUR', diet: 55, hotel: 200 },
  { code: 'FR', name: 'Francja', currency: 'EUR', diet: 55, hotel: 200 },
  { code: 'GB', name: 'Wielka Brytania', currency: 'GBP', diet: 45, hotel: 220 },
  { code: 'IE', name: 'Irlandia', currency: 'EUR', diet: 52, hotel: 160 },
  { code: 'IT', name: 'Włochy', currency: 'EUR', diet: 53, hotel: 192 },
  { code: 'ES', name: 'Hiszpania', currency: 'EUR', diet: 50, hotel: 200 },
  { code: 'PT', name: 'Portugalia', currency: 'EUR', diet: 49, hotel: 150 },
  { code: 'DK', name: 'Dania', currency: 'DKK', diet: 446, hotel: 1430 },
  { code: 'SE', name: 'Szwecja', currency: 'SEK', diet: 510, hotel: 2000 },
  { code: 'NO', name: 'Norwegia', currency: 'NOK', diet: 496, hotel: 1650 },
  { code: 'FI', name: 'Finlandia', currency: 'EUR', diet: 53, hotel: 180 },
  { code: 'CH', name: 'Szwajcaria', currency: 'CHF', diet: 88, hotel: 220 },
  { code: 'LU', name: 'Luksemburg', currency: 'EUR', diet: 55, hotel: 200 },
  { code: 'LT', name: 'Litwa', currency: 'EUR', diet: 45, hotel: 150 },
  { code: 'LV', name: 'Łotwa', currency: 'EUR', diet: 57, hotel: 132 },
  { code: 'EE', name: 'Estonia', currency: 'EUR', diet: 45, hotel: 110 },
  { code: 'HU', name: 'Węgry', currency: 'EUR', diet: 44, hotel: 143 },
  { code: 'RO', name: 'Rumunia', currency: 'EUR', diet: 42, hotel: 110 },
  { code: 'BG', name: 'Bułgaria', currency: 'EUR', diet: 40, hotel: 120 },
  { code: 'HR', name: 'Chorwacja', currency: 'EUR', diet: 42, hotel: 125 },
  { code: 'SI', name: 'Słowenia', currency: 'EUR', diet: 45, hotel: 143 },
  { code: 'GR', name: 'Grecja', currency: 'EUR', diet: 50, hotel: 160 },
  { code: 'UA', name: 'Ukraina', currency: 'EUR', diet: 41, hotel: 180 },
  { code: 'US', name: 'Stany Zjednoczone', currency: 'USD', diet: 59, hotel: 200 },
  { code: 'CA', name: 'Kanada', currency: 'CAD', diet: 71, hotel: 190 },
  { code: 'TR', name: 'Turcja', currency: 'USD', diet: 53, hotel: 185 },
  { code: 'AE', name: 'Zjednoczone Emiraty Arabskie', currency: 'EUR', diet: 43, hotel: 220 },
  { code: 'CN', name: 'Chiny', currency: 'EUR', diet: 55, hotel: 170 },
  { code: 'JP', name: 'Japonia', currency: 'JPY', diet: 7532, hotel: 22000 },
  { code: 'XX', name: 'Inny kraj (stawka ogólna)', currency: 'EUR', diet: 41, hotel: 140 },
]

export const countryOf = (code: string): Country | null => COUNTRIES.find(c => c.code === code) ?? null

export interface TripInput {
  /** 'YYYY-MM-DDTHH:mm' (czas lokalny) – start i koniec podróży (za granicą: przekroczenie granicy) */
  start: string
  end: string
  /** 'PL' albo kod kraju z COUNTRIES */
  country: string
  /** Liczba zapewnionych bezpłatnie posiłków w czasie całej podróży */
  meals?: { breakfast?: number; lunch?: number; dinner?: number }
  /** Noclegi bez rachunku (ryczałt) – liczba nocy */
  lumpNights?: number
  /** Noclegi z rachunkiem – łączna kwota i liczba nocy (w walucie kraju) */
  hotelAmount?: number
  hotelNights?: number
  /** Ryczałt na dojazdy komunikacją miejscową (gdy pracownik nie miał zapewnionego dojazdu) */
  localTransport?: boolean
  /** Przejazdy własnym autem (kilometrówka) */
  mileage?: { km: number; rateClass: RateClass }[]
  /** Inne koszty (bilety, paliwo, parking, opłaty) w PLN, z dokumentami */
  otherCostsPln?: number
  /** Kurs NBP waluty kraju (z dnia poprzedzającego wypłatę zaliczki albo rozliczenie) */
  rate?: number
  /** Zaliczka wypłacona przed podróżą (PLN) */
  advancePln?: number
}

export interface TripResult {
  hours: number
  currency: string
  dietRate: number
  /** Liczba diet (np. 2.5 albo 1,333) */
  diets: number
  dietGross: number
  mealReduction: number
  diet: number
  lumpNights: number
  hotel: number
  localTransport: number
  /** Suma w walucie kraju (diety, noclegi, ryczałty) */
  foreignTotal: number
  /** To samo w PLN (kurs) */
  foreignPln: number
  mileage: number
  other: number
  total: number
  toPay: number
  warnings: string[]
  lines: string[]
}

const r2 = (n: number) => Math.round(n * 100) / 100
const hoursBetween = (a: string, b: string) => (Date.parse(b + ':00Z') - Date.parse(a + ':00Z')) / 3_600_000

/** Ułamek diety za niepełną dobę albo podróż do 24 h. */
function partialDiet(hours: number, foreign: boolean, longTrip: boolean): number {
  if (hours <= 0) return 0
  if (foreign) return hours <= 8 ? 1 / 3 : hours <= 12 ? 0.5 : 1
  if (!longTrip) return hours < 8 ? 0 : hours <= 12 ? 0.5 : 1
  return hours <= 8 ? 0.5 : 1
}

export function settleTrip(i: TripInput): TripResult {
  const warnings: string[] = []
  const lines: string[] = []
  const foreign = i.country !== 'PL'
  const c = foreign ? countryOf(i.country) ?? countryOf('XX')! : null
  const currency = c?.currency ?? 'UAH'
  const dietRate = c?.diet ?? DOMESTIC_DIET
  const hotelLimit = c?.hotel ?? DOMESTIC_DIET * 20
  const hours = Math.max(0, r2(hoursBetween(i.start, i.end)))
  if (!(hours > 0)) warnings.push('Koniec podróży musi być po jej rozpoczęciu')

  const fullDays = hours > 24 ? Math.floor(hours / 24) : 0
  const rest = hours > 24 ? hours - fullDays * 24 : hours
  const diets = fullDays + partialDiet(rest, foreign, hours > 24)
  const dietGross = r2(diets * dietRate)
  lines.push(
    hours > 24
      ? `${fullDays} pełnych dób + ${r2(rest)} h → ${r2(diets)} diety × ${dietRate} ${currency}`
      : `${hours} h → ${r2(diets)} diety × ${dietRate} ${currency}`,
  )

  const m = i.meals ?? {}
  const pct = foreign ? { breakfast: 0.15, lunch: 0.3, dinner: 0.3 } : { breakfast: 0.25, lunch: 0.5, dinner: 0.25 }
  const mealReduction = r2(((m.breakfast ?? 0) * pct.breakfast + (m.lunch ?? 0) * pct.lunch + (m.dinner ?? 0) * pct.dinner) * dietRate)
  const diet = Math.max(0, r2(dietGross - mealReduction))
  if (mealReduction) lines.push(`Posiłki zapewnione: −${mealReduction} ${currency}`)

  const nights = Math.max(0, Math.floor(i.lumpNights ?? 0))
  const lumpNights = r2(nights * (foreign ? 0.25 * hotelLimit : 1.5 * dietRate))
  if (nights) lines.push(`Ryczałt za ${nights} nocleg(i) bez rachunku: ${lumpNights} ${currency}`)
  const hotel = r2(Math.max(0, i.hotelAmount ?? 0))
  const hotelNights = Math.max(0, Math.floor(i.hotelNights ?? 0))
  if (hotel && hotelNights && hotel / hotelNights > hotelLimit)
    warnings.push(`Nocleg z rachunkiem przekracza limit ${hotelLimit} ${currency} za noc – nadwyżkę zwraca się tylko za zgodą pracodawcy`)
  if (nights && hours <= 24 && !foreign) warnings.push('Ryczałt za nocleg przysługuje za co najmniej 6 h noclegu między 21:00 a 7:00')

  const daysStarted = Math.ceil(hours / 24 - 1e-9)
  const localTransport = i.localTransport ? r2(daysStarted * dietRate * (foreign ? 0.1 : 0.2)) : 0
  if (localTransport) lines.push(`Ryczałt na komunikację miejscową: ${daysStarted} dni × ${foreign ? '10%' : '20%'} diety`)

  const foreignTotal = r2(diet + lumpNights + hotel + localTransport)
  const rate = foreign ? Number(i.rate) || 0 : 1
  if (foreign && !rate) warnings.push(`Wpisz kurs NBP ${currency}, żeby przeliczyć na złote`)
  const foreignPln = r2(foreignTotal * rate)

  const mileage = r2((i.mileage ?? []).reduce((s, x) => s + (Number(x.km) || 0) * STATUTORY_RATE[x.rateClass], 0))
  if (mileage) lines.push(`Przejazd własnym autem: ${mileage} zł (stawki za km z rozporządzenia)`)
  const other = r2(Math.max(0, i.otherCostsPln ?? 0))
  const total = r2(foreignPln + mileage + other)
  const toPay = r2(total - (Number(i.advancePln) || 0))
  return { hours, currency, dietRate, diets: r2(diets * 1000) / 1000, dietGross, mealReduction, diet, lumpNights, hotel, localTransport, foreignTotal, foreignPln, mileage, other, total, toPay, warnings, lines }
}
