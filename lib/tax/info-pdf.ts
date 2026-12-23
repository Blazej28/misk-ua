/**
 * „Informacja o zobowiązaniach podatkowych” od księgowej (PDF): rozpoznanie i odczyt pozycji.
 * PDF czyta model AI (jak wyciągi w lib/bank/pdf.ts) i zwraca linie w stałym formacie,
 * które parsujemy tutaj deterministycznie (i testujemy bez AI).
 */
import { accountForPayment } from '@/lib/invoicing/validators'
import type { ObligationTaxType } from './match'

export interface TaxInfoItem {
  tax_type: ObligationTaxType
  label: string
  symbol: string | null
  period: string // YYYY-MM
  amount: number
  due_date: string | null
  account_number: string | null
  title: string | null
}

export interface TaxInfo {
  isTaxInfo: boolean
  company: string | null
  nip: string | null
  period: string | null
  author: string | null
  items: TaxInfoItem[]
  warnings: string[]
}

export const TAX_INFO_PROMPT = `Jesteś asystentem księgowym. Załączony PDF to zwykle „Informacja o zobowiązaniach podatkowych” od biura rachunkowego dla klienta
(kwoty VAT, CIT, PIT, PIT-4, ZUS do zapłaty za miesiąc). Przepisz dane dokładnie z dokumentu, niczego nie wymyślaj.
Odpowiedz wyłącznie liniami tekstu, bez komentarzy i bez bloków kodu. Pola oddzielaj znakiem |.
Pierwsza linia:
H|nazwa firmy klienta|NIP klienta albo puste|okres MM/RRRR (z nagłówka „za 09/2026”)|kto sporządził
Daty sporządzenia dokumentu nie przepisuj.
Potem jedna linia na każdą pozycję do zapłaty:
Z|nagłówek pozycji (np. podatek VAT)|symbol formularza (np. VAT-7, CIT-8, PIT-4R, PIT-5L, DRA)|okres z pola „Okres” (np. 26M09 = wrzesień 2026)|kwota (kropka dziesiętna, bez spacji)|termin płatności z pola „Termin” RRRR-MM-DD albo puste|numer konta|tytułem
Jeśli dokument nie jest informacją o podatkach lub składkach do zapłaty, odpowiedz jedną linią: X`

const num = (s: string | undefined) => {
  const v = Number((s ?? '').replace(/[\s ]/g, '').replace(/PLN|zł/gi, '').replace(',', '.'))
  return s && s.trim() && Number.isFinite(v) ? Math.round(v * 100) / 100 : null
}
const pad = (n: number) => String(n).padStart(2, '0')

/** „09/2026”, „2026-09”, „26M09”, „wrzesień 2026” → „2026-09”. */
export function normalizePeriod(s: string | null | undefined): string | null {
  const t = (s ?? '').trim().toUpperCase()
  let m = t.match(/\b(\d{2})M(0[1-9]|1[0-2])\b/)
  if (m) return `20${m[1]}-${m[2]}`
  m = t.match(/\b(0?[1-9]|1[0-2])[./-](20\d{2})\b/)
  if (m) return `${m[2]}-${pad(Number(m[1]))}`
  m = t.match(/\b(20\d{2})[./-](0?[1-9]|1[0-2])\b/)
  if (m) return `${m[1]}-${pad(Number(m[2]))}`
  m = t.match(/\b(\d{2})K0?([1-4])\b/)
  if (m) return `20${m[1]}-${pad(Number(m[2]) * 3)}`
  return null
}

/** „26.10.2026”, „2026-10-26” → „2026-10-26”. */
export function normalizeDate(s: string | null | undefined): string | null {
  const t = (s ?? '').trim()
  let m = t.match(/\b(20\d{2})-(\d{2})-(\d{2})\b/)
  if (m) return `${m[1]}-${m[2]}-${m[3]}`
  m = t.match(/\b(\d{1,2})[.](\d{1,2})[.](20\d{2})\b/)
  if (m) return `${m[3]}-${pad(Number(m[2]))}-${pad(Number(m[1]))}`
  return null
}

/** Typ zobowiązania z symbolu formularza / nagłówka pozycji. */
export function typeFromSymbol(symbol: string | null, label: string | null): ObligationTaxType | null {
  const t = `${symbol ?? ''} ${label ?? ''}`.toUpperCase()
  if (/\bZUS\b|SK[ŁL]ADK|\bDRA\b|UBEZPIECZE/.test(t)) return 'ZUS'
  if (/\bPPK\b/.test(t)) return 'PPK'
  if (/\bVAT\b|VAT-?\d|JPK/.test(t)) return 'VAT'
  if (/\bCIT\b|CIT-?\d/.test(t)) return 'CIT'
  if (/PIT-?4R?\b|PIT-?8AR|WYNAGRODZE|PRACOWNIK/.test(t)) return 'PIT4'
  if (/\bPIT\b|PIT-?\d|\bPPE\b|RYCZA[ŁL]T|DOCHODOW/.test(t)) return 'PIT'
  return null
}

/** Dzień terminu, gdy dokument go nie podaje: ZUS i zaliczki 20., VAT 25. następnego miesiąca. */
export function defaultDue(type: ObligationTaxType, period: string): string {
  const [y, m] = period.split('-').map(Number)
  const ny = m === 12 ? y + 1 : y
  const nm = m === 12 ? 1 : m + 1
  return `${ny}-${pad(nm)}-${type === 'VAT' ? 25 : 20}`
}

/** Parsuje odpowiedź modelu (linie H|…, Z|…, X). */
export function parseTaxInfoLines(text: string): TaxInfo {
  const r: TaxInfo = { isTaxInfo: true, company: null, nip: null, period: null, author: null, items: [], warnings: [] }
  let sawAny = false
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim().replace(/^[-*]\s*/, '')
    const f = line.split('|').map(x => x.trim())
    if (f[0] === 'X' && f.length === 1) r.isTaxInfo = false
    else if (f[0] === 'H') {
      sawAny = true
      r.company = f[1] || null
      r.nip = (f[2] ?? '').replace(/\D/g, '') || null
      r.period = normalizePeriod(f[3])
      // Starszy format miał jeszcze datę sporządzenia przed autorem – pomijamy ją
      r.author = (f.length >= 6 ? f[5] : f[4]) || null
    } else if (f[0] === 'Z') {
      sawAny = true
      const label = f[1] || ''
      const symbol = f[2] || null
      const type = typeFromSymbol(symbol, label)
      const period = normalizePeriod(f[3]) ?? r.period
      const amount = num(f[4])
      if (!type) {
        r.warnings.push(`Nie rozpoznano rodzaju pozycji „${label || symbol}”`)
        continue
      }
      if (!period || amount === null || amount < 0) {
        r.warnings.push(`Pozycja „${label || symbol}” nie ma okresu albo kwoty`)
        continue
      }
      r.items.push({
        tax_type: type,
        label: label || symbol || type,
        symbol,
        period,
        amount,
        due_date: normalizeDate(f[5]) ?? defaultDue(type, period),
        account_number: accountForPayment(f[6]),
        title: f[7] || null,
      })
    }
  }
  if (!sawAny) r.isTaxInfo = false
  // Ta sama pozycja dwa razy (np. VAT w dwóch liniach) – sumujemy
  const merged = new Map<string, TaxInfoItem>()
  for (const it of r.items) {
    const k = `${it.period}|${it.tax_type}`
    const prev = merged.get(k)
    if (prev) prev.amount = Math.round((prev.amount + it.amount) * 100) / 100
    else merged.set(k, { ...it })
  }
  r.items = [...merged.values()]
  if (r.isTaxInfo && !r.items.length) r.warnings.push('W dokumencie nie znaleziono kwot do zapłaty')
  return r
}

const norm = (s: string) =>
  s
    .toUpperCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/Ł/g, 'L')
    .replace(/SP(\.|OLKA)?\s*Z\s*O\.?\s*O\.?|S\.?\s*A\.?$|SP\.?\s*J\.?|SP\.?\s*K\.?|SPOLKA|Z OGRANICZONA ODPOWIEDZIALNOSCIA/g, ' ')
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim()

/** Czy dokument dotyczy tej firmy (NIP albo nazwa). null = nie da się stwierdzić. */
export function sameCompany(info: Pick<TaxInfo, 'company' | 'nip'>, company: { name?: string | null; nip?: string | null }): boolean | null {
  const nip = (company.nip ?? '').replace(/\D/g, '')
  if (info.nip && nip) return info.nip === nip
  if (!info.company || !company.name) return null
  const a = norm(info.company)
  const b = norm(company.name)
  if (!a || !b) return null
  return a === b || a.includes(b) || b.includes(a)
}
