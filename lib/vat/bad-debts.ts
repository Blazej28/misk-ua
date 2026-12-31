import { mulRound, round2 } from '@/lib/utils'

/**
 * Ulga na złe długi w VAT – obliczenia (bez bazy).
 *
 * Sprzedaż (art. 89a ustawy o VAT): w okresie, w którym minęło 90 dni od terminu płatności, wierzyciel może zmniejszyć
 * podstawę i VAT należny o niezapłaconą część (ust. 1, 1a, 3). Gdy później dostanie pieniądze, zwiększa je z powrotem
 * w okresie zapłaty (ust. 4).
 * Zakupy (art. 89b): dłużnik musi zmniejszyć odliczony VAT w okresie, w którym minął 90. dzień, chyba że zapłacił
 * najpóźniej ostatniego dnia tego okresu (ust. 1, 1a, 2). Po zapłacie odliczenie wraca w okresie zapłaty (ust. 4).
 */

export type DebtSide = 'sale' | 'purchase'
export type DebtStage = 'relief' | 'return'

export interface DebtPayment {
  date: string
  /** w walucie faktury */
  amount: number
}

/** Dane dokumentu potrzebne w wierszu ewidencji JPK (kopia z chwili zatwierdzenia). */
export interface DebtDocument {
  number: string
  issue_date: string
  sale_date: string | null
  due_date: string
  nip: string | null
  name: string | null
  ksef_number: string | null
}

export interface DebtInvoice extends DebtDocument {
  side: DebtSide
  source: 'app' | 'ksef'
  id: string
  currency: string
  /** kwota wymagalna w terminie płatności (brutto bez zatrzymanej kaucji), w walucie faktury */
  gross: number
  /** cała kwota brutto, w walucie faktury – do proporcji */
  total: number
  /** netto w PLN */
  net: number
  /** sprzedaż: K_15…K_20 z ewidencji; zakup: { K_46: odliczony VAT } – w PLN, dla całej faktury */
  k: Record<string, number>
  /** wpłaty (także kompensaty i korekty zmniejszające) */
  payments: DebtPayment[]
}

/** Zatwierdzona pozycja (wiersz tabeli vat_bad_debts). */
export interface DebtRecord {
  id: string
  side: DebtSide
  source: 'app' | 'ksef'
  invoice_id: string
  stage: DebtStage
  /** okres ewidencji RRRR-MM */
  period: string
  /** relief: termin płatności; return: data zapłaty */
  event_date: string
  k: Record<string, number>
  net: number
  /** relief: ile było zapłacone i ile zostało, w walucie faktury; return: zapłacona część */
  paid: number
  unpaid: number
  currency: string
  doc: DebtDocument
}

export interface DebtRow extends DebtDocument {
  side: DebtSide
  source: 'app' | 'ksef'
  invoice_id: string
  stage: DebtStage
  period: string
  event_date: string
  /** relief: dzień, w którym minęło 90 dni */
  day90: string | null
  currency: string
  paid: number
  /** relief: niezapłacone; return: zapłacone po uldze (w walucie faktury) */
  unpaid: number
  net: number
  vat: number
  k: Record<string, number>
}

const addDays = (d: string, n: number) =>
  new Date(new Date(`${d}T12:00:00Z`).getTime() + n * 86400000).toISOString().slice(0, 10)
const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10)

/** Okres rozliczeniowy VAT (miesiąc albo kwartał), do którego należy miesiąc RRRR-MM. */
export function vatPeriod(ym: string, quarterly: boolean): { from: string; to: string; months: string[] } {
  const [y, m] = ym.split('-').map(Number)
  const first = quarterly ? Math.floor((m - 1) / 3) * 3 + 1 : m
  const last = quarterly ? first + 2 : m
  const months = Array.from({ length: last - first + 1 }, (_, i) => `${y}-${String(first + i).padStart(2, '0')}`)
  return { from: `${months[0]}-01`, to: lastDay(y, last), months }
}

const VAT_KEYS = ['K_16', 'K_18', 'K_20', 'K_46', 'K_47']
export const debtVat = (k: Record<string, number>) => round2(VAT_KEYS.reduce((s, key) => s + (k[key] ?? 0), 0))

const paidUntil = (inv: DebtInvoice, date: string) =>
  round2(inv.payments.filter(p => p.date <= date).reduce((s, p) => s + p.amount, 0))

const scale = (k: Record<string, number>, share: number, sign: 1 | -1) =>
  Object.fromEntries(Object.entries(k).map(([key, v]) => [key, sign * mulRound(2, v, share) || 0]))

const doc = (inv: DebtInvoice): DebtDocument => ({
  number: inv.number,
  issue_date: inv.issue_date,
  sale_date: inv.sale_date,
  due_date: inv.due_date,
  nip: inv.nip,
  name: inv.name,
  ksef_number: inv.ksef_number,
})

/**
 * Ulga (sprzedaż) albo obowiązkowa korekta odliczenia (zakup) dla faktury, null = nie dotyczy.
 * Wpłaty liczą się: sprzedaż – do terminu złożenia JPK (25. dzień po okresie), zakup – do końca okresu.
 */
export function reliefFor(inv: DebtInvoice, quarterly: boolean): DebtRow | null {
  if (!(inv.gross > 0) || !(debtVat(inv.k) > 0)) return null
  const day90 = addDays(inv.due_date, 90)
  const period = vatPeriod(day90.slice(0, 7), quarterly)
  // art. 89a ust. 2 pkt 5: 3 lata od końca roku wystawienia (tylko wierzyciel)
  if (inv.side === 'sale' && period.to > `${Number(inv.issue_date.slice(0, 4)) + 3}-12-31`) return null
  const paid = paidUntil(inv, inv.side === 'sale' ? addDays(period.to, 25) : period.to)
  const unpaid = round2(inv.gross - paid)
  if (unpaid <= 0.004) return null
  const share = unpaid / inv.total
  const k = scale(inv.k, share, -1)
  return {
    ...doc(inv),
    side: inv.side,
    source: inv.source,
    invoice_id: inv.id,
    stage: 'relief',
    period: day90.slice(0, 7),
    event_date: inv.due_date,
    day90,
    currency: inv.currency,
    paid,
    unpaid,
    net: -mulRound(2, inv.net, share),
    vat: debtVat(k),
    k,
  }
}

/**
 * Zapłata po uldze: zwiększenie VAT należnego (sprzedaż) albo odliczenia (zakup), osobno za każdy miesiąc zapłaty.
 * `stale` = zapłata z okresu ulgi albo wcześniejsza, której przy zatwierdzeniu nie było: ulgę trzeba policzyć od nowa.
 */
export function returnsFor(
  relief: DebtRecord,
  payments: readonly DebtPayment[],
  quarterly: boolean,
): { rows: DebtRow[]; stale: boolean } {
  if (!(relief.unpaid > 0)) return { rows: [], stale: false }
  const end = vatPeriod(relief.period, quarterly).to
  const source: Record<string, number> = {}
  for (const [key, v] of Object.entries(relief.k)) source[key === 'K_46' ? 'K_47' : key] = -v
  const upTo = (cum: number) => Math.min(relief.unpaid, Math.max(0, round2(cum - relief.paid)))
  let cum = 0
  let before = 0
  let stale = false
  const months = new Map<string, { from: number; to: number; date: string }>()
  for (const p of [...payments].sort((a, b) => a.date.localeCompare(b.date))) {
    cum = round2(cum + p.amount)
    const now = upTo(cum)
    if (now === before) continue
    if (p.date <= end) stale = true
    else {
      const ym = p.date.slice(0, 7)
      const m = months.get(ym)
      months.set(ym, { from: m?.from ?? before, to: now, date: p.date })
    }
    before = now
  }
  if (stale) return { rows: [], stale: true }
  // Różnica dwóch zaokrągleń narastająco: po pełnej zapłacie suma zwrotów = kwota ulgi co do grosza
  const part = (v: number, m: { from: number; to: number }) =>
    round2(mulRound(2, v, m.to / relief.unpaid) - mulRound(2, v, m.from / relief.unpaid))
  const rows = [...months].map(([period, m]): DebtRow => {
    const k = Object.fromEntries(Object.entries(source).map(([key, v]) => [key, part(v, m)]))
    return {
      ...relief.doc,
      side: relief.side,
      source: relief.source,
      invoice_id: relief.invoice_id,
      stage: 'return',
      period,
      event_date: m.date,
      day90: null,
      currency: relief.currency,
      paid: round2(m.to - m.from),
      unpaid: round2(m.to - m.from),
      net: part(-relief.net, m),
      vat: debtVat(k),
      k,
    }
  })
  return { rows: rows.filter(r => r.vat || r.net), stale: false }
}

/** Pozycja z ekranu: wyliczona i ewentualnie zatwierdzona. */
export interface BadDebtView extends DebtRow {
  /** identyfikator zatwierdzonej pozycji */
  approvedId: string | null
  /** changed – po zatwierdzeniu zmieniły się kwoty albo data; stale – zapłata z okresu ulgi, policz ulgę od nowa */
  problem: 'changed' | 'stale' | null
}

const count = (n: number) =>
  `${n} ${n === 1 ? 'faktura' : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100) ? 'faktury' : 'faktur'}`

/** Uwagi przy zamykaniu miesiąca: obowiązkowe korekty i zwiększenia, których nikt nie zatwierdził, oraz możliwa ulga. */
export function badDebtWarnings(d: { sales: BadDebtView[]; purchases: BadDebtView[] }, month: string): string[] {
  const all = [...d.sales, ...d.purchases].filter(r => r.period === month)
  const open = (side: DebtSide, stage: DebtStage) =>
    all.filter(r => !r.approvedId && r.side === side && r.stage === stage).length
  const where = 'w VAT-UE, VAT-27, złe długi → „Ulga na złe długi”'
  const out: string[] = []
  const must = open('purchase', 'relief')
  if (must)
    out.push(
      `Zakupy niezapłacone 90 dni po terminie: ${count(must)}. Trzeba zmniejszyć odliczony VAT (art. 89b). Zatwierdź korektę ${where}.`,
    )
  const back = open('sale', 'return')
  if (back)
    out.push(
      `Klient zapłacił po uldze na złe długi: ${count(back)}. Trzeba zwiększyć VAT należny (art. 89a ust. 4). Zatwierdź korektę ${where}.`,
    )
  const can = open('sale', 'relief') + open('purchase', 'return')
  if (can) out.push(`Można zmniejszyć VAT z powodu złych długów: ${count(can)}. Sprawdź ${where}.`)
  const wrong = all.filter(r => r.problem).length
  if (wrong)
    out.push(
      `Zatwierdzone korekty złych długów, w których potem zmieniły się wpłaty albo kwoty: ${count(wrong)}. Sprawdź ${where}.`,
    )
  return out
}

/** Czy zatwierdzona pozycja nadal zgadza się z wyliczeniem (kwoty i data). */
export const sameDebt = (a: Pick<DebtRow, 'k' | 'event_date'>, b: Pick<DebtRecord, 'k' | 'event_date'>) =>
  a.event_date === b.event_date &&
  [...new Set([...Object.keys(a.k), ...Object.keys(b.k)])].every(
    key => Math.abs((a.k[key] ?? 0) - (b.k[key] ?? 0)) < 0.005,
  )
