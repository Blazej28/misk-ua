/**
 * Dokument zatwierdzony za okres już rozliczony (VAT/JPK, PIT/CIT): czysta logika bez bazy.
 * Wyliczenie różnicy i opis możliwych rozwiązań. Decyzję podatkową podejmuje księgowa: tu tylko alarm i opcje.
 */

export type LateKind = 'sale' | 'purchase'

export interface SettledReason {
  code: 'closed' | 'jpk' | 'tax_sent' | 'checklist' | 'deadline'
  label: string
}

export interface LateOption {
  key: 'correction' | 'current_period' | 'declaration' | 'none'
  title: string
  text: string
}

export interface LateDeltas {
  vat: number
  revenue: number
  cost: number
  tax: number
  taxLabel: string
}

const r2 = (n: number) => Math.round(n * 100) / 100
export const monthLabel = (m: string) => `${m.slice(5, 7)}.${m.slice(0, 4)}`

/** Miesiąc następny po podanym (RRRR-MM) */
export function nextMonth(m: string): string {
  const y = Number(m.slice(0, 4))
  const mo = Number(m.slice(5, 7))
  return mo === 12 ? `${y + 1}-01` : `${y}-${String(mo + 1).padStart(2, '0')}`
}

/** Termin JPK_V7 za miesiąc: 25. dzień następnego miesiąca (RRRR-MM-DD) */
export function vatDeadline(month: string): string {
  return `${nextMonth(month)}-25`
}

/** Czy termin JPK_V7 (i zaliczki PIT/CIT, 20.) za miesiąc już minął */
export function deadlinePassed(month: string, today: string): boolean {
  return today > vatDeadline(month)
}

/** Miesiąc, do którego trafia dokument po zatwierdzeniu: sprzedaż wg daty sprzedaży (albo wystawienia), zakup wg daty wystawienia */
export function documentMonth(dates: { saleDate?: string | null; issueDate?: string | null }, basis: 'sale' | 'issue' = 'sale'): string | null {
  const d = basis === 'issue' ? dates.issueDate ?? dates.saleDate : dates.saleDate ?? dates.issueDate
  return d && /^\d{4}-\d{2}/.test(d) ? d.slice(0, 7) : null
}

/** Ile pełnych miesięcy dzieli okres dokumentu od bieżącego (0 = ten sam miesiąc) */
export function monthsBetween(from: string, to: string): number {
  return (Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12 + Number(to.slice(5, 7)) - Number(from.slice(5, 7))
}

/** Różnica w rozliczeniu okresu po dołożeniu dokumentu. VAT: + do zapłaty więcej, − mniej. */
export function lateDeltas(
  kind: LateKind,
  amounts: { net: number; vat: number; vatDeduction?: number; vatPayer?: boolean },
  rule: { label: string; rate: number; base: 'income' | 'revenue' | 'none' },
): LateDeltas {
  const vatPayer = amounts.vatPayer !== false
  if (kind === 'sale') {
    const revenue = r2(vatPayer ? amounts.net : amounts.net + amounts.vat)
    const vat = vatPayer ? r2(amounts.vat) : 0
    const tax = rule.base === 'none' ? 0 : r2(revenue * rule.rate)
    return { vat, revenue, cost: 0, tax, taxLabel: rule.label }
  }
  const deduction = amounts.vatDeduction ?? 1
  const deducted = vatPayer ? r2(amounts.vat * deduction) : 0
  const cost = r2(amounts.net + (amounts.vat - deducted))
  const tax = rule.base === 'income' ? r2(-cost * rule.rate) : 0
  return { vat: -deducted, revenue: 0, cost, tax, taxLabel: rule.label }
}

const zl = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n).toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} zł`

/** Krótki opis wpływu na rozliczenie, np. „VAT +230,00 zł, PIT +228,00 zł (szacunek)” */
export function deltaSummary(d: LateDeltas): string {
  const parts = [`VAT ${zl(d.vat)}`]
  if (d.revenue) parts.push(`przychód ${zl(d.revenue)}`)
  if (d.cost) parts.push(`koszty ${zl(d.cost)}`)
  parts.push(`${d.taxLabel} ${zl(d.tax)} (szacunek)`)
  return parts.join(', ')
}

/**
 * Możliwe rozwiązania dla księgowej. Nie wybieramy za nią: to opis opcji z podstawą.
 * receivedMonth: miesiąc otrzymania dokumentu (dodania zdjęcia) – dla zakupu decyduje o prawie do odliczenia VAT.
 */
export function lateOptions(kind: LateKind, opts: { month: string; receivedMonth: string; deltas: LateDeltas; deadlinePassed: boolean }): LateOption[] {
  const { month, receivedMonth, deltas, deadlinePassed: late } = opts
  const m = monthLabel(month)
  const t = deltas.taxLabel
  if (kind === 'sale') {
    return [
      {
        key: 'correction',
        title: `Korekta JPK_V7 za ${m}`,
        text:
          `Sprzedaż wykazuje się w okresie, w którym powstał obowiązek podatkowy (${m}) – nie można jej przenieść na bieżący miesiąc. ` +
          `Trzeba złożyć korektę JPK_V7 (ewidencja i deklaracja) za ${m} i dopłacić różnicę VAT z odsetkami.` +
          (late ? ' Termin za ten okres minął: razem z korektą warto złożyć czynny żal (art. 16 KKS), zanim urząd sam wykryje zaległość.' : ''),
      },
      {
        key: 'declaration',
        title: `Zaliczka ${t} za ${m}`,
        text:
          t === 'Ryczałt'
            ? `Ryczałt za ${m} był za niski: dopłata różnicy z odsetkami za zwłokę (zaliczki ryczałtu nie narastają).`
            : `Przychód należy do ${m}. Zaliczki ${t} liczone są narastająco, więc różnica wyjdzie w najbliższej zaliczce, ale za ${m} powstała zaległość – dopłata z odsetkami. Gdy rok jest już rozliczony zeznaniem rocznym, potrzebna jest korekta zeznania.`,
      },
      { key: 'none', title: 'Inna decyzja / bez zmian', text: 'Np. faktura była już ujęta w rozliczeniu inną drogą. Zapisz krótko powód.' },
    ]
  }
  const gap = monthsBetween(month, receivedMonth)
  return [
    {
      key: 'current_period',
      title: 'Odliczenie VAT w bieżącym okresie',
      text:
        `VAT naliczony można odliczyć w okresie otrzymania faktury albo w jednym z 3 kolejnych (art. 86 ust. 10, 10b i 11 ustawy o VAT). ` +
        (gap <= 3
          ? `Faktura z ${m} dotarła w ${monthLabel(receivedMonth)}, więc zwykle można ją ująć w bieżącym rozliczeniu bez korekty za ${m}.`
          : `Faktura z ${m} dotarła dopiero w ${monthLabel(receivedMonth)}: jeśli wcześniej jej nie było, odliczenie w bieżącym okresie jest możliwe; jeśli była otrzymana dawno – potrzebna korekta.`) +
        ' Wybranie tej opcji przenosi zakup do bieżącego miesiąca.',
    },
    {
      key: 'correction',
      title: `Korekta JPK_V7 za ${m}`,
      text: `Zwiększa VAT naliczony za ${m} (różnica na korzyść firmy: nadpłata albo mniejsza kwota do zapłaty). Czynny żal nie jest potrzebny, bo nie powstaje zaległość. Korektę można złożyć do 5 lat.`,
    },
    {
      key: 'declaration',
      title: `Koszt w ${t}`,
      text:
        t === 'Ryczałt'
          ? 'Na ryczałcie koszty nie zmniejszają podatku – zmienia się tylko VAT.'
          : `W KPiR koszt ujmuje się zwykle wg daty wystawienia (${m}): korekta zapisu i zaliczki za ${m} daje nadpłatę. Niektóre koszty (np. pośrednie w CIT) można ująć w dacie poniesienia, czyli w bieżącym okresie – decyduje księgowa.`,
    },
    { key: 'none', title: 'Inna decyzja / bez zmian', text: 'Np. dokument nie jest kosztem albo był już ujęty. Zapisz krótko powód.' },
  ]
}

// ---------- Pewny odczyt = od razu dokument, wątpliwy = szkic do sprawdzenia ----------

const validNip = (s: string | null | undefined) => {
  const d = (s ?? '').replace(/\D/g, '')
  if (d.length !== 10) return false
  const w = [6, 5, 7, 2, 3, 4, 5, 6, 7]
  const sum = w.reduce((t, x, i) => t + x * Number(d[i]), 0)
  return sum % 11 === Number(d[9])
}

/**
 * Wątpliwości co do odczytu zakupu. Pusta lista = odczyt pewny: faktura od razu trafia do kosztów i VAT
 * (jak dawniej). Coś na liście = zostaje szkicem do zatwierdzenia, a lista mówi, co sprawdzić.
 */
export function purchaseDoubts(
  r: {
    kind: 'invoice' | 'simplified' | 'receipt'
    number: string | null
    issueDate: string | null
    sellerNip: string | null
    sellerName: string | null
    lines: { gross: number }[]
    net: number
    vat: number
    gross: number
    currency: string
    confidence: number
    note: string | null
  },
  opts: { today: string; isPdf?: boolean },
): string[] {
  const out: string[] = []
  const minConf = opts.isPdf ? 0.8 : 0.9
  if (r.confidence < minConf) out.push(r.kind === 'receipt' ? 'Paragon słabo czytelny – sprawdź kwoty' : 'Odczyt niepewny – sprawdź dane i kwoty')
  if (r.note) out.push(r.note)
  if (!r.issueDate) out.push('Brak daty wystawienia')
  else if (r.issueDate > opts.today) out.push('Data wystawienia w przyszłości')
  if (r.kind === 'invoice') {
    if (!r.number) out.push('Brak numeru faktury')
    if (!validNip(r.sellerNip)) out.push('Brak albo błędny NIP sprzedawcy')
  }
  if (!r.sellerName) out.push('Brak nazwy sprzedawcy')
  if (Math.abs(r.net + r.vat - r.gross) > 0.02) out.push('Netto + VAT nie zgadza się z kwotą brutto')
  const linesGross = r.lines.reduce((t, l) => t + l.gross, 0)
  if (r.lines.length && Math.abs(linesGross - r.gross) > 0.05) out.push('Suma pozycji różni się od kwoty dokumentu')
  if ((r.currency || 'UAH') !== 'UAH') out.push(`Waluta ${r.currency} – sprawdź kurs`)
  return out
}

/** Wątpliwości co do odczytu sprzedaży (oprócz ostrzeżeń z odczytu zdjęcia) */
export function saleDoubts(
  p: { number: string | null; issueDate: string | null; buyerNip: string | null; buyerName: string | null; confidence: number; note: string | null; currency: string },
  warnings: string[],
  opts: { today: string; isPdf?: boolean },
): string[] {
  const out = [...warnings]
  if (p.confidence < (opts.isPdf ? 0.8 : 0.9) && !out.some(w => /niepewny/.test(w))) out.push('Odczyt niepewny – sprawdź pozycje i kwoty')
  if (!p.issueDate) out.push('Brak daty wystawienia')
  else if (p.issueDate > opts.today) out.push('Data wystawienia w przyszłości')
  if (p.buyerNip && !validNip(p.buyerNip)) out.push('Błędny NIP nabywcy')
  if (!p.buyerName) out.push('Brak nazwy nabywcy')
  if ((p.currency || 'UAH') !== 'UAH') out.push(`Waluta ${p.currency} – sprawdź kurs`)
  return out
}
