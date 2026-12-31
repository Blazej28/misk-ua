/**
 * Lista płac, lista rachunków (umowy zlecenia / o dzieło) albo pojedynczy rachunek od księgowej (PDF,
 * np. z InsERT nexo, Symfonii, Optimy). PDF czyta model AI i zwraca linie w stałym formacie,
 * które parsujemy tutaj deterministycznie (i testujemy bez AI) – tak jak informację podatkową w lib/tax/info-pdf.ts.
 */
import { normalizeDate, normalizePeriod } from '@/lib/tax/info-pdf'
import { round2 } from '@/lib/utils'

/** LP – lista płac (umowy o pracę), LR – lista rachunków (zlecenia / dzieło), R – pojedynczy rachunek. */
export type AccountantPayrollKind = 'LP' | 'LR' | 'R'
export type PayrollPersonContract = 'employment_contract' | 'civil_law' | 'task_order'

export interface AccountantPayrollPerson {
  name: string
  contract: PayrollPersonContract
  gross: number
  zusEmployee: number
  health: number
  pit: number
  costs: number
  net: number
  toPay: number
  employerZus: number
  billNumber: string | null
  billDate: string | null
}

export interface AccountantPayroll {
  isPayroll: boolean
  kind: AccountantPayrollKind
  company: string | null
  nip: string | null
  number: string | null
  title: string | null
  period: string | null // YYYY-MM
  paymentDate: string | null
  people: AccountantPayrollPerson[]
  totals: { gross: number; toPay: number } | null
  warnings: string[]
}

export const KIND_LABEL: Record<AccountantPayrollKind, string> = {
  LP: 'Lista płac',
  LR: 'Lista rachunków',
  R: 'Rachunek',
}

export const PAYROLL_PDF_PROMPT = `Jesteś asystentem kadrowo-płacowym. Załączony PDF może być dokumentem płacowym od biura rachunkowego:
listą płac (umowy o pracę), listą rachunków (umowy zlecenia lub o dzieło) albo pojedynczym rachunkiem do umowy zlecenia / o dzieło.
Przepisz dane dokładnie z dokumentu, niczego nie wymyślaj i nie przeliczaj. Kwoty z kropką dziesiętną, bez spacji.
Odpowiedz wyłącznie liniami tekstu, bez komentarzy i bez bloków kodu. Pola oddzielaj znakiem |.
Pierwsza linia:
H|rodzaj: LP (lista płac) albo LR (lista rachunków) albo R (pojedynczy rachunek)|nazwa firmy płatnika|NIP płatnika albo puste|numer listy lub rachunku (np. LP 1/11/2026)|nazwa listy w cudzysłowie (np. Administracja, Umowy zlecenia) albo puste|okres MM/RRRR (z „za listopad-2026”)|data wypłaty RRRR-MM-DD albo puste
Potem jedna linia na każdą osobę (bez wiersza „Razem”):
P|nazwisko i imię|umowa: UP (o pracę), UZ (zlecenie) albo UD (o dzieło)|brutto|składki ZUS pracownika razem (pole „Składki ZUS” w kolumnie naliczeń)|ubezpieczenie zdrowotne|zaliczka na podatek (pole „Zaliczka”)|koszty uzyskania|netto|do wypłaty|składki pracodawcy razem (emerytalna+rentowa+wypadkowa+FP i FS+FGŚP)|numer rachunku albo puste|data rachunku RRRR-MM-DD albo puste
Na końcu, jeśli dokument ma wiersz „Razem”:
S|brutto razem|do wypłaty razem
Jeśli dokument nie jest listą płac, listą rachunków ani rachunkiem do umowy, odpowiedz jedną linią: X`

const num = (s: string | undefined) => {
  const v = Number(
    (s ?? '')
      .replace(/[\s ]/g, '')
      .replace(/UAH|грн\.?|₴|PLN|zł/gi, '')
      .replace(',', '.'),
  )
  return s && s.trim() && Number.isFinite(v) ? Math.round(v * 100) / 100 : null
}
const MONTHS = ['stycz', 'lut', 'mar', 'kwie', 'maj', 'czerw', 'lip', 'sierp', 'wrze', 'pa[zź]dz', 'listop', 'grud']

/** „11/2026”, „listopad-2026”, „2026-11” → „2026-11”. */
export function payrollPeriod(s: string | null | undefined): string | null {
  const p = normalizePeriod(s)
  if (p) return p
  const t = (s ?? '').toLowerCase()
  const y = t.match(/20\d{2}/)?.[0]
  const i = MONTHS.findIndex(m => new RegExp(m).test(t))
  return y && i >= 0 ? `${y}-${String(i + 1).padStart(2, '0')}` : null
}

const contractOf = (code: string, kind: AccountantPayrollKind, title: string | null): PayrollPersonContract => {
  const c = code.toUpperCase()
  if (c === 'UP') return 'employment_contract'
  if (c === 'UD' || /dzie[lł]/i.test(title ?? '')) return 'task_order'
  if (c === 'UZ') return 'civil_law'
  return kind === 'LP' ? 'employment_contract' : 'civil_law'
}

/** Parsuje odpowiedź modelu (linie H|…, P|…, S|…, X). */
export function parsePayrollLines(text: string): AccountantPayroll {
  const r: AccountantPayroll = {
    isPayroll: true,
    kind: 'LP',
    company: null,
    nip: null,
    number: null,
    title: null,
    period: null,
    paymentDate: null,
    people: [],
    totals: null,
    warnings: [],
  }
  let sawHeader = false
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim().replace(/^[-*]\s*/, '')
    const f = line.split('|').map(x => x.trim())
    if (f[0] === 'X' && f.length === 1) r.isPayroll = false
    else if (f[0] === 'H') {
      sawHeader = true
      const k = (f[1] ?? '').toUpperCase()
      r.kind = k === 'LR' || k === 'R' ? k : 'LP'
      r.company = f[2] || null
      r.nip = (f[3] ?? '').replace(/\D/g, '') || null
      r.number = f[4] || null
      r.title = (f[5] ?? '').replace(/^["„”]+|["„”]+$/g, '').trim() || null
      r.period = payrollPeriod(f[6])
      r.paymentDate = normalizeDate(f[7])
    } else if (f[0] === 'P') {
      const name = (f[1] ?? '').replace(/\s+/g, ' ').trim()
      const gross = num(f[3])
      const toPay = num(f[9]) ?? num(f[8])
      if (!name || gross === null || toPay === null) {
        r.warnings.push(`Pominięto wiersz „${name || line.slice(0, 40)}” – brak kwot`)
        continue
      }
      r.people.push({
        name,
        contract: contractOf(f[2] ?? '', r.kind, r.title),
        gross,
        zusEmployee: num(f[4]) ?? 0,
        health: num(f[5]) ?? 0,
        pit: num(f[6]) ?? 0,
        costs: num(f[7]) ?? 0,
        net: num(f[8]) ?? toPay,
        toPay,
        employerZus: num(f[10]) ?? 0,
        billNumber: f[11] || null,
        billDate: normalizeDate(f[12]),
      })
    } else if (f[0] === 'S') {
      const gross = num(f[1])
      const toPay = num(f[2])
      if (gross !== null && toPay !== null) r.totals = { gross, toPay }
    }
  }
  if (!sawHeader || !r.people.length) {
    if (r.isPayroll && sawHeader) r.warnings.push('W dokumencie nie znaleziono osób z kwotami')
    if (!sawHeader) r.isPayroll = false
  }
  if (r.totals && r.people.length) {
    const g = round2(r.people.reduce((a, p) => a + p.gross, 0))
    const t = round2(r.people.reduce((a, p) => a + p.toPay, 0))
    if (Math.abs(g - r.totals.gross) > 0.05 || Math.abs(t - r.totals.toPay) > 0.05) {
      r.warnings.push(
        `Suma odczytanych osób (brutto ${g.toFixed(2)}, do wypłaty ${t.toFixed(2)}) różni się od wiersza „Razem” (${r.totals.gross.toFixed(2)} / ${r.totals.toPay.toFixed(2)}) – sprawdź listę`,
      )
    }
  }
  return r
}

/** Nazwa listy w Kadrach, np. „Lista płac LP 1/11/2026 „Administracja” (od księgowej)”. */
export function payrollListName(p: Pick<AccountantPayroll, 'kind' | 'number' | 'title' | 'period'>): string {
  const label = KIND_LABEL[p.kind]
  const no = p.number && !p.number.toUpperCase().startsWith(label.toUpperCase()) ? ` ${p.number}` : ''
  const title = p.title ? ` „${p.title}”` : ''
  const period = !p.number && p.period ? ` ${p.period.slice(5)}/${p.period.slice(0, 4)}` : ''
  return `${label}${no}${title}${period} (od księgowej)`.replace(/\s+/g, ' ').trim()
}

/** Imię i nazwisko z „NAZWISKO IMIĘ” (tak drukują programy płacowe). */
export function splitPersonName(full: string): { first_name: string; last_name: string } {
  const cap = (w: string) =>
    w.toLowerCase().replace(/(^|[-'\s])(\p{L})/gu, (_m, a: string, b: string) => a + b.toUpperCase())
  const parts = full.trim().split(/\s+/)
  if (parts.length === 1) return { first_name: '', last_name: cap(parts[0]) }
  return { first_name: cap(parts[parts.length - 1]), last_name: cap(parts.slice(0, -1).join(' ')) }
}

/** Klucz porównania osoby – bez polskich znaków i niezależny od kolejności imienia i nazwiska. */
export function personKey(s: string): string {
  return s
    .toUpperCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/Ł/g, 'L')
    .replace(/[^A-Z\s-]/g, ' ')
    .split(/[\s-]+/)
    .filter(Boolean)
    .sort()
    .join(' ')
}

/** Czy nazwa pliku / opis wskazuje na dokument płacowy (żeby nie czytać AI każdego PDF-a). */
export function looksLikePayroll(texts: (string | null | undefined)[]): boolean {
  return /lista\s*p[lł]a|listap[lł]|lista\s*rach|rachun|list[ay]?\s*wynagrodze|umow[ay]?\s*zleceni|\bLP\s*\d|\bLR\s*\d/i.test(
    texts.filter(Boolean).join(' '),
  )
}
