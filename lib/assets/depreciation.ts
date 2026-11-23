/**
 * Plan amortyzacji środków trwałych i wartości niematerialnych i prawnych (WNiP).
 *
 * Metody (ustawy o PIT/CIT):
 * - liniowa: wartość początkowa × stawka / 12 co miesiąc,
 * - degresywna: stawka × współczynnik (do 2,0) od wartości netto na początek roku; gdy odpis liniowy
 *   byłby wyższy, przechodzimy na liniową,
 * - jednorazowa: cała wartość w miesiącu przyjęcia do używania (niskocenne do 10 000 zł, de minimis),
 * - brak: grunty i inne składniki, których się nie amortyzuje.
 * Odpisy zaczynamy od miesiąca następującego po przyjęciu do używania. Ulepszenia zwiększają wartość
 * od miesiąca następującego po ich dacie. Likwidacja / sprzedaż kończy odpisy w tym miesiącu.
 * Dla samochodów osobowych część odpisu ponad limit (150 000 zł, 100 000 zł dla aut spalinowych
 * o emisji CO2 ≥ 50 g/km) nie jest kosztem podatkowym.
 */

export type DepreciationMethod = 'linear' | 'degressive' | 'one_time' | 'none'

export const METHOD_LABELS: Record<DepreciationMethod, string> = {
  linear: 'Liniowa',
  degressive: 'Degresywna',
  one_time: 'Jednorazowa',
  none: 'Nie amortyzuje się',
}

export interface AssetInput {
  id: string
  name: string
  initial_value: number
  commissioning_date: string
  method: DepreciationMethod
  /** roczna stawka w % */
  rate: number
  degressive_factor?: number | null
  /** odpisy dokonane przed wprowadzeniem do aplikacji (umorzenie początkowe) */
  opening_depreciation?: number | null
  /** miesiąc (YYYY-MM), od którego aplikacja liczy odpisy (przy przeniesieniu z innego programu) */
  opening_month?: string | null
  liquidation_date?: string | null
  /** limit wartości dla samochodu osobowego; odpis proporcjonalnie ponad limit nie jest kosztem */
  cost_limit?: number | null
  improvements?: { change_date: string; amount: number }[]
}

export interface DepreciationEntry {
  month: string
  amount: number
  /** część odpisu będąca kosztem podatkowym */
  taxCost: number
  value: number
  accumulated: number
  net: number
}

const r2 = (n: number) => Math.round(n * 100) / 100

function addMonth(ym: string, n = 1): string {
  const [y, m] = ym.split('-').map(Number)
  const d = new Date(Date.UTC(y, m - 1 + n, 1))
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
}

/** Pełny plan odpisów do całkowitego umorzenia albo do miesiąca `until` (YYYY-MM). */
export function depreciationPlan(a: AssetInput, until?: string): DepreciationEntry[] {
  const out: DepreciationEntry[] = []
  if (a.method === 'none' || !(a.initial_value > 0) || !a.commissioning_date) return out
  const commission = a.commissioning_date.slice(0, 7)
  const end = until ?? addMonth(commission, 12 * 100)
  const liq = a.liquidation_date ? a.liquidation_date.slice(0, 7) : null
  const improvements = (a.improvements ?? []).map(i => ({ month: addMonth(i.change_date.slice(0, 7)), amount: Number(i.amount) || 0 }))
  let value = a.initial_value
  let accumulated = Number(a.opening_depreciation) || 0
  const limitShare = (v: number) => (a.cost_limit && a.cost_limit > 0 && v > a.cost_limit ? a.cost_limit / v : 1)

  if (a.method === 'one_time') {
    const amount = r2(value - accumulated)
    if (amount > 0) {
      const taxCost = r2(amount * limitShare(value))
      out.push({ month: commission, amount, taxCost, value, accumulated: r2(value), net: 0 })
    }
    return out
  }

  let month = addMonth(commission)
  if (a.opening_month && a.opening_month > month) month = a.opening_month
  const factor = Math.min(2, Math.max(1, Number(a.degressive_factor) || 2))
  let yearBaseNet = value - accumulated
  let degressiveActive = a.method === 'degressive'
  let safety = 0
  while (month <= end && safety++ < 1200) {
    for (const i of improvements) if (i.month === month) value = r2(value + i.amount)
    if (month.endsWith('-01')) {
      yearBaseNet = value - accumulated
    }
    const linear = (value * a.rate) / 100 / 12
    let amount = linear
    if (degressiveActive) {
      const deg = (yearBaseNet * a.rate * factor) / 100 / 12
      if (deg > linear) amount = deg
      else degressiveActive = false
    }
    amount = r2(Math.min(amount, value - accumulated))
    if (amount <= 0) break
    accumulated = r2(accumulated + amount)
    out.push({ month, amount, taxCost: r2(amount * limitShare(value)), value, accumulated, net: r2(value - accumulated) })
    if (liq && month >= liq) break
    month = addMonth(month)
  }
  return out
}

/** Odpisy w danym roku (dla KPiR, księgi i raportów). */
export function depreciationForYear(a: AssetInput, year: number): DepreciationEntry[] {
  return depreciationPlan(a, `${year}-12`).filter(e => e.month.startsWith(`${year}-`))
}

/**
 * Najczęstsze grupy KŚT i stawki amortyzacji z Wykazu rocznych stawek (załącznik do ustaw o PIT i CIT).
 * Księgowa może wpisać inną stawkę ręcznie.
 */
export const KST_PRESETS: { group: string; label: string; rate: number }[] = [
  { group: '0', label: 'Grunty (nie amortyzuje się)', rate: 0 },
  { group: '1', label: 'Budynki niemieszkalne', rate: 2.5 },
  { group: '1', label: 'Lokale mieszkalne / budynki mieszkalne', rate: 1.5 },
  { group: '2', label: 'Obiekty inżynierii lądowej i wodnej', rate: 4.5 },
  { group: '3', label: 'Kotły i maszyny energetyczne', rate: 7 },
  { group: '4', label: 'Maszyny ogólnego zastosowania', rate: 14 },
  { group: '4', label: 'Komputery i sprzęt IT (KŚT 491)', rate: 30 },
  { group: '5', label: 'Maszyny specjalistyczne', rate: 14 },
  { group: '6', label: 'Urządzenia techniczne', rate: 10 },
  { group: '7', label: 'Samochody osobowe i ciężarowe (KŚT 741, 742)', rate: 20 },
  { group: '8', label: 'Narzędzia, przyrządy, ruchomości, wyposażenie', rate: 20 },
  { group: '8', label: 'Telefony komórkowe (KŚT 806)', rate: 20 },
  { group: 'WNiP', label: 'Licencje i programy komputerowe', rate: 50 },
  { group: 'WNiP', label: 'Koszty prac rozwojowych', rate: 20 },
  { group: 'WNiP', label: 'Pozostałe WNiP (wartość firmy, know-how)', rate: 20 },
]
