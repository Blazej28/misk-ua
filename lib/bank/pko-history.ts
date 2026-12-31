import type { ParsedTx } from './parse'
import { pageToLines, type PdfItem } from '@/lib/pdf/text'
import { round2 } from '@/lib/utils'

/**
 * „Historia rachunku” / „Zestawienie operacji” z PKO BP (iPKO) w PDF — odczyt bez AI, z warstwy tekstowej.
 * Kolumny: Data operacji | Data waluty (ją zapisujemy) | Typ transakcji | Opis (pola „Etykieta : wartość”) | Kwota | Saldo po.
 * To nie jest wyciąg: operacje są wstępne, a późniejszy wyciąg za ten okres ich nie zdubluje (lib/bank/dedupe.ts).
 */

export interface HistoryResult {
  account: string | null
  period: { from: string; to: string } | null
  transactions: ParsedTx[]
  opening_balance: number | null
  closing_balance: number | null
  warnings: string[]
}

const DATE = /^\d{4}-\d{2}-\d{2}$/
const MONEY = /^[+-]?\d[\d\s ]*,\d{2}$/
const money = (s: string) => Number(s.replace(/[\s +]/g, '').replace(',', '.'))

export function isPkoHistory(pages: PdfItem[][]): boolean {
  const first = (pages[0] ?? []).map(i => i.s).join(' ')
  return (
    /HISTORIA RACHUNKU/i.test(first) &&
    /numer rachunku/i.test(first) &&
    pages.some(p => p.some(i => i.s === 'Kwota w PLN' || /^Kwota w [A-Z]{3}$/.test(i.s)))
  )
}

interface RawTx {
  date: string
  amount: number
  currency: string
  type: string[]
  desc: string[]
  /** Blokada kartowa „W rozliczeniu” — jeszcze nie zaksięgowana (brak daty operacji), nie zapisujemy jej. */
  pending?: boolean
}

/**
 * Łączy linie jednego pola. Bank tnie długie wartości co 35 znaków (format Elixir), a w PDF łamie
 * pełne linie (ok. 34 znaki) w środku słowa — w obu przypadkach łączymy bez spacji.
 */
function joinValue(parts: string[]): string {
  let out = ''
  let prev = ''
  for (const p of parts) {
    if (!out) out = p
    else out += out.length % 35 === 0 || prev.length >= 33 ? p : ` ${p}`
    prev = p
  }
  return out.trim()
}

/** Pola opisu „Etykieta : wartość” (wartość może być w tej samej linii albo w kolejnych). */
export function descFields(lines: string[]): Map<string, string> {
  // Etykieta złamana na dwie linie, np. „Numer faktury VAT lub okres płatności” + „zbiorczej :”
  const merged: string[] = []
  for (const l of lines) {
    if (merged.length && /^[a-ząćęłńóśźż][^:]{0,40} :/.test(l)) merged[merged.length - 1] += ` ${l}`
    else merged.push(l)
  }
  const fields = new Map<string, string[]>()
  let cur: string | null = null
  for (const l of merged) {
    const m = l.match(/^'?([A-ZĄĆĘŁŃÓŚŹŻ][^:]{0,80}?) :\s*(.*)$/)
    if (m) {
      cur = m[1].toLowerCase().replace(/\s+/g, ' ')
      if (!fields.has(cur)) fields.set(cur, [])
      if (m[2]) fields.get(cur)!.push(m[2])
    } else if (cur) fields.get(cur)!.push(l)
  }
  return new Map([...fields].map(([k, v]) => [k, joinValue(v)]))
}

const digits = (s: string | undefined) => {
  const d = (s ?? '').replace(/[\s-]/g, '').toUpperCase()
  return /^[A-Z]{0,2}\d{10,34}$/.test(d) ? d : null
}

export function toParsedTx(r: RawTx): ParsedTx {
  const f = descFields(r.desc)
  const type = r.type.join(' ').replace(/\s+-$/, '').trim()
  const get = (...k: string[]) => k.map(x => f.get(x)).find(v => v && v.trim()) || null
  const card = f.has('lokalizacja')
  let name = get('nazwa nadawcy', 'nazwa odbiorcy')
  if (!name && card) name = [get('adres'), get('miasto')].filter(Boolean).join(', ') || null
  const tytul = get('tytuł')
  let title: string | null
  const vat = get('kwota vat')
  if (vat) {
    // Podzielona płatność — w tym samym zapisie co komunikat MT940 (lib/bank/purchase-rank.ts → parseSplitPayment)
    const v = vat.replace(/\s*[A-Z]{3}$/, '').trim()
    const txt = [get('dodatkowy opis'), tytul].filter(Boolean).join(' ')
    title = `/VAT/${v}/IDC/${get('identyfikator odbiorcy') ?? ''}/INV/${get('numer faktury vat lub okres płatności zbiorczej') ?? ''}${txt ? `/TXT/${txt}` : ''}`
  } else if (get('symbol formularza')) {
    title = [get('symbol formularza'), get('okres płatności'), get('nazwa i nr identyfikatora'), tytul]
      .filter(Boolean)
      .join(' ')
  } else if (card) {
    title = `${type}${name ? ` ${name}` : ''}`
  } else if (tytul && /\p{L}/u.test(tytul)) {
    title = tytul
  } else {
    title = [type, tytul].filter(Boolean).join(' ') || null
  }
  const refDigits = (tytul ?? '').match(/\d{15,}/g)?.pop() ?? null
  return {
    booking_date: r.date,
    amount: round2(r.amount),
    currency: r.currency,
    counterparty_name: name,
    counterparty_account: digits(get('rachunek nadawcy', 'rachunek odbiorcy') ?? undefined),
    title,
    bank_ref: get('referencje własne zleceniodawcy', 'numer referencyjny') ?? refDigits,
  }
}

export function parsePkoHistory(pages: PdfItem[][]): HistoryResult {
  const warnings: string[] = []
  const firstLines = pageToLines(pages[0] ?? [])
  const all = firstLines.join('\n')
  const account = all.match(/numer rachunku:\s*([\dA-Z ]{10,40})/i)?.[1]?.replace(/\s/g, '') ?? null
  // „Od dnia” / „Do dnia”: data stoi w tej samej linii, ale bywa przesunięta o kilka punktów w pionie
  const dateNear = (label: string) => {
    const l = (pages[0] ?? []).find(i => i.s === label)
    if (!l) return undefined
    return (pages[0] ?? [])
      .filter(i => DATE.test(i.s) && i.x > l.x && Math.abs(i.y - l.y) <= 6)
      .sort((a, b) => Math.abs(a.y - l.y) - Math.abs(b.y - l.y))[0]?.s
  }
  const from = dateNear('Od dnia')
  const to = dateNear('Do dnia')
  const period = from && to && from <= to ? { from, to } : null

  const raw: RawTx[] = []
  let currency = 'UAH'
  for (const items of pages) {
    const amtHdr = items.find(i => /^Kwota w [A-Z]{3}$/.test(i.s))
    const descHdr = items.find(i => i.s === 'Opis')
    const typeHdr = items.find(i => i.s === 'Typ transakcji')
    if (!amtHdr || !descHdr || !typeHdr) continue
    currency = amtHdr.s.slice(-3)
    const top = amtHdr.y - 15 // pod dwuwierszowym nagłówkiem tabeli
    const foot = items.find(i => /^Dokument elektroniczny/.test(i.s))?.y ?? 0
    const body = items.filter(i => i.y < top && i.y > foot + 2)
    const sameRow = (a: number, b: number) => Math.abs(a - b) <= 2
    const opDates = body.filter(i => i.x < typeHdr.x - 40 && i.x < 100 && DATE.test(i.s))
    // Blokady kartowe („W rozliczeniu”) mają tylko datę w drugiej kolumnie — to też początek wiersza,
    // inaczej ich opis doklejał się do poprzedniej operacji
    const holds = body.filter(
      i => i.x >= 100 && i.x < typeHdr.x - 5 && DATE.test(i.s) && !opDates.some(o => sameRow(o.y, i.y)),
    )
    const starts = [...opDates, ...holds].map(i => i.y).sort((a, b) => b - a)
    // Każdy element należy do operacji, której wiersz startowy jest najbliżej nad nim (albo do operacji z poprzedniej strony)
    const pageTx: RawTx[] = starts.map(y => {
      const row = body.filter(i => sameRow(i.y, y))
      // Pierwsza liczba w wierszu to kwota, druga to saldo po operacji
      const nums = row.filter(i => i.x > descHdr.x + 60 && MONEY.test(i.s)).sort((a, b) => a.x - b.x)
      return {
        // Data waluty (druga kolumna) — tę datę ma oficjalny wyciąg i MT940 z PKO; data operacji bywa późniejsza (karty)
        date: (
          row.find(i => i.x >= 100 && i.x < typeHdr.x - 5 && DATE.test(i.s)) ??
          row.find(i => i.x < 100 && DATE.test(i.s))!
        ).s,
        amount: nums[0] ? money(nums[0].s) : NaN,
        currency,
        type: [],
        desc: [],
        pending: !opDates.some(o => sameRow(o.y, y)),
      }
    })
    const ordered = [...body].sort((a, b) => b.y - a.y || a.x - b.x)
    for (const it of ordered) {
      if (it.x < typeHdr.x - 5 || (it.x > descHdr.x + 60 && MONEY.test(it.s))) continue
      let idx = -1
      for (let k = 0; k < starts.length; k++) if (starts[k] >= it.y - 2) idx = k
      const tx = idx >= 0 ? pageTx[idx] : raw[raw.length - 1]
      if (!tx) continue
      if (it.x < descHdr.x - 5) tx.type.push(it.s)
      else tx.desc.push(it.s)
    }
    raw.push(...pageTx)
  }

  const transactions: ParsedTx[] = []
  let bad = 0
  const holds = raw.filter(r => r.pending)
  for (const r of raw) {
    if (r.pending) continue
    if (!Number.isFinite(r.amount) || r.amount === 0) {
      bad++
      continue
    }
    transactions.push(toParsedTx(r))
  }
  if (bad) warnings.push(`Pominięto ${bad} wierszy bez poprawnej kwoty`)

  // Kontrola z podsumowaniem na pierwszej stronie (liczba i suma uznań oraz obciążeń)
  const sumLine = (label: RegExp) => {
    const i = firstLines.findIndex(l => label.test(l))
    const nums = (firstLines[i + 1] ?? '').split(/\s{2,}/).filter(s => MONEY.test(s) || /^\d+$/.test(s))
    return i >= 0 && nums.length >= 2
      ? { count: Number(nums[nums.length - 2]), sum: money(nums[nums.length - 1]) }
      : null
  }
  const credits = sumLine(/Liczba uzna/)
  const debits = sumLine(/Liczba obci/)
  const inc = transactions.filter(t => t.amount > 0)
  const out = transactions.filter(t => t.amount < 0)
  const sum = (l: ParsedTx[]) => round2(l.reduce((s, t) => s + t.amount, 0))
  // Blokady są w podsumowaniu banku, ale nie są jeszcze operacjami — pojawią się po zaksięgowaniu (w kolejnej historii lub wyciągu)
  const holdOut = holds.filter(h => h.amount < 0)
  const holdIn = holds.filter(h => h.amount > 0)
  const holdSum = (l: RawTx[]) => round2(l.reduce((s, h) => s + (Number.isFinite(h.amount) ? h.amount : 0), 0))
  if (holds.length) {
    warnings.push(
      `${holds.length} ${holds.length === 1 ? 'blokada kartowa' : holds.length < 5 ? 'blokady kartowe' : 'blokad kartowych'} „W rozliczeniu” (razem ${holdSum(holds).toFixed(2).replace('.', ',')} грн) nie ${holds.length === 1 ? 'jest zapisywana' : 'są zapisywane'} — bank jeszcze ich nie zaksięgował. Pojawią się jako zwykłe operacje w kolejnej historii rachunku lub wyciągu.`,
    )
  }
  const fullIn = [...inc.map(t => t.amount), ...holdIn.map(h => h.amount)]
  const fullOut = [...out.map(t => t.amount), ...holdOut.map(h => h.amount)]
  const total = (l: number[]) => round2(l.reduce((s, a) => s + a, 0))
  if (
    (credits && (credits.count !== fullIn.length || Math.abs(credits.sum - total(fullIn)) > 0.01)) ||
    (debits && (debits.count !== fullOut.length || Math.abs(debits.sum - total(fullOut)) > 0.01))
  ) {
    warnings.push(
      `Odczytane operacje nie zgadzają się z podsumowaniem banku (uznania ${fullIn.length}/${credits?.count ?? '?'}, obciążenia ${fullOut.length}/${debits?.count ?? '?'}). Sprawdź podgląd.`,
    )
  }

  return { account, period, transactions, opening_balance: null, closing_balance: null, warnings }
}
