/**
 * WZ otrzymane od dostawców (dokumenty wydania): wspólne, czyste funkcje bez bazy.
 *
 * - wzKey: numer WZ sprowadzony do klucza porównania (wielkie litery, bez spacji i znaków, bez przedrostka „WZ”),
 *   żeby „WZ 12/2026”, „WZ/12/2026” i „12/2026” z pola faktury były tym samym dokumentem,
 * - extractWzNumbers: numery WZ z tekstu faktury (pole KSeF Fa/WZ, uwagi, opisy pozycji),
 * - matchInvoiceLines: projekty z pozycji WZ przeniesione na pozycje faktury (po nazwie towaru).
 */
import { WZ_COUNTRY } from './wz-country'
import { round2 } from '@/lib/utils'

export interface WzLine {
  line_no: number
  name: string
  quantity: number | null
  unit: string | null
  project_id: string | null
  unit_price?: number | null
  net_amount?: number | null
}

export interface InvoiceLineRef {
  line_no: number
  name: string
}

const upper = (s: string) => s.normalize('NFKC').toUpperCase()
const alnum = (s: string) => upper(s).replace(/[^\p{L}\p{N}]+/gu, '')

/** Klucz numeru WZ do porównań (pusty, gdy w numerze nie ma cyfry). */
export function wzKey(raw: string | null | undefined, prefixes: readonly string[] = WZ_COUNTRY.prefixes): string {
  let k = alnum(String(raw ?? ''))
  if (!/\d/.test(k)) return ''
  for (const p of prefixes) {
    const pk = alnum(p)
    if (pk && k.startsWith(pk) && /\d/.test(k.slice(pk.length))) {
      k = k.slice(pk.length)
      break
    }
  }
  return k
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * Numery WZ z tekstów faktury. `structured` to wartości pól, które zawierają same numery (KSeF Fa/WZ,
 * Peppol DespatchDocumentReference); `texts` to uwagi i opisy, w których szukamy słowa kluczowego (np. „WZ”)
 * i listy numerów po nim („WZ 12/2026, 13/2026”). Zwraca numery w oryginalnym zapisie, bez powtórzeń kluczy.
 */
export function extractWzNumbers(
  structured: (string | null | undefined)[],
  texts: (string | null | undefined)[],
  cfg: { keywords: readonly string[]; prefixes: readonly string[] } = WZ_COUNTRY,
): string[] {
  const out = new Map<string, string>()
  const add = (raw: string) => {
    const v = raw.trim().replace(/^[\s:#.,\/-]+|[\s:;#.,-]+$/g, '')
    const k = wzKey(v, cfg.prefixes)
    if (k && k.length >= 2 && !out.has(k)) out.set(k, v)
  }
  for (const s of structured) if (s) for (const part of String(s).split(/[,;\n]+/)) add(part)
  const kw = [...cfg.keywords]
    .sort((a, b) => b.length - a.length)
    .map(escapeRe)
    .join('|')
  if (!kw) return [...out.values()]
  // Słowo kluczowe nie może być częścią innego słowa (np. „WZór”)
  const re = new RegExp(`(?<![\\p{L}\\p{N}])(?:${kw})(?![\\p{L}])`, 'giu')
  const TOKEN = /^[\p{L}\p{N}][\p{L}\p{N}\/._-]*$/u
  const SKIP = /^(NR|NO|Č|Č\.|NUMER|NUMERY|ČÍSLO|№|N|НОМЕР|ВІД|Z|ZE|OD|DO|DNIA|ZO|DŇA|NA|ПО|ЗА)$/u
  for (const t of texts) {
    if (!t) continue
    const text = String(t)
    for (const m of text.matchAll(re)) {
      const tail = text.slice((m.index ?? 0) + m[0].length, (m.index ?? 0) + m[0].length + 160).split(/\n/)[0]
      const parts = tail.split(/\s*(?:[,;]|\s(?:i|oraz|a|и|та|і|й)\s)\s*/u)
      for (const [i, p0] of parts.entries()) {
        // Pomijamy słowa typu „nr”, „z dnia”, dwukropki
        const words = p0.trim().split(/\s+/).filter(Boolean)
        const cleaned = words
          .map(w => w.replace(/^[:#№]+|[:]+$/g, ''))
          .filter(w => w && !SKIP.test(upper(w).replace(/\.$/, '')))
        const tok = cleaned[0]
        if (!tok || !/\d/.test(tok) || !TOKEN.test(tok.replace(/^[\/._-]+/, ''))) {
          if (i === 0) continue
          break
        }
        // Data po numerze („z dnia 03.12.2026”) to nie kolejny numer
        if (/^\d{1,2}[.-]\d{1,2}[.-]\d{2,4}$/.test(tok) && i > 0) break
        add(tok)
      }
    }
  }
  return [...out.values()]
}

/** Słowa nazwy towaru do porównania (bez znaków, od 2 znaków). */
function words(name: string): Set<string> {
  return new Set(
    upper(name)
      .split(/[^\p{L}\p{N}]+/u)
      .filter(w => w.length >= 2),
  )
}

/** Podobieństwo nazw 0..1 (wspólne słowa / słowa krótszej nazwy). */
export function nameSimilarity(a: string, b: string): number {
  const ka = alnum(a)
  const kb = alnum(b)
  if (!ka || !kb) return 0
  if (ka === kb) return 1
  const wa = words(a)
  const wb = words(b)
  if (!wa.size || !wb.size) return 0
  let common = 0
  for (const w of wa) if (wb.has(w)) common++
  return common / Math.min(wa.size, wb.size)
}

/** Część pozycji faktury przypisana do projektu (share 0..1; suma części = 1). */
export interface LinePart {
  project_id: string | null
  share: number
}

export interface LineMatch {
  line_no: number
  project_id: string | null
  /** z której WZ i pozycji przyszedł projekt (null = nie znaleziono pozycji) */
  source: 'line' | 'single_project' | null
  /** Pozycja faktury dzielona między kilka projektów (te same towary z WZ na różne projekty); udziały po ilości */
  parts?: LinePart[]
}

const round4 = (n: number) => Math.round(n * 10_000) / 10_000

/** Udziały projektów w grupie pozycji WZ (po ilości; bez ilości – po równo). */
function projectShares(lines: Pick<WzLine, 'project_id' | 'quantity'>[]): LinePart[] {
  const byProject = new Map<string | null, number>()
  const useQty = lines.every(l => l.quantity != null && Number(l.quantity) > 0)
  for (const l of lines)
    byProject.set(l.project_id ?? null, (byProject.get(l.project_id ?? null) ?? 0) + (useQty ? Number(l.quantity) : 1))
  const total = [...byProject.values()].reduce((a, b) => a + b, 0) || 1
  return [...byProject.entries()]
    .map(([project_id, w]) => ({ project_id, share: round4(w / total) }))
    .sort((a, b) => b.share - a.share)
}

/**
 * Projekty z pozycji WZ na pozycje faktury:
 * 1. pozycja faktury o tej samej / podobnej nazwie co pozycja WZ (podobieństwo ≥ 0,6) dostaje jej projekt;
 *    gdy ten sam towar jest na WZ kilka razy z różnymi projektami – pozycja faktury dzieli się między nie po ilości,
 * 2. gdy wszystkie opisane pozycje WZ mają jeden projekt – każda pozycja faktury dostaje ten projekt
 *    (np. faktura zbiorcza z innymi nazwami albo transport),
 * 3. w pozostałych przypadkach pozycja zostaje bez projektu (pokaże się w raporcie „Nieopisane”).
 */
export function matchInvoiceLines(
  invoiceLines: InvoiceLineRef[],
  wzLines: (Pick<WzLine, 'name' | 'project_id'> & { quantity?: number | null })[],
): LineMatch[] {
  const described = wzLines.filter(l => l.project_id)
  const projects = [...new Set(described.map(l => l.project_id as string))]
  const single = projects.length === 1 ? projects[0] : null
  return invoiceLines.map(il => {
    let best = 0
    const scored = wzLines.map(wl => {
      const s = nameSimilarity(il.name, wl.name)
      if (s > best) best = s
      return { wl, s }
    })
    const top = best >= 0.6 ? scored.filter(x => x.s >= best - 1e-9 && x.wl.project_id).map(x => x.wl) : []
    if (top.length) {
      const parts = projectShares(top.map(l => ({ project_id: l.project_id, quantity: l.quantity ?? null })))
      if (parts.length === 1) return { line_no: il.line_no, project_id: parts[0].project_id, source: 'line' as const }
      return { line_no: il.line_no, project_id: parts[0].project_id, source: 'line' as const, parts }
    }
    if (single) return { line_no: il.line_no, project_id: single, source: 'single_project' as const }
    return { line_no: il.line_no, project_id: null, source: null }
  })
}

/** Jeden projekt dla całej faktury (wszystkie pozycje mają ten sam i żadna nie jest dzielona), inaczej null. */
export function wholeInvoiceProject(matches: LineMatch[]): string | null {
  if (matches.some(m => (m.parts?.length ?? 0) > 1)) return null
  const ps = new Set(matches.map(m => m.project_id))
  if (ps.size !== 1) return null
  return [...ps][0] ?? null
}

/**
 * Pozycja faktury dzielona na części (kwoty i ilość proporcjonalnie, grosze do pierwszej części).
 * Pierwsza część zachowuje numer pozycji, kolejne dostają numery od `nextNo`.
 */
export function splitAllocation<
  T extends { line_no: number; quantity: string | null; net_amount: number; gross_amount: number },
>(line: T, parts: LinePart[], nextNo: () => number): (T & { project_id: string | null })[] {
  if (parts.length <= 1) return [{ ...line, project_id: parts[0]?.project_id ?? null }]
  const q = toNumber(line.quantity)
  const out = parts.map((p, i) => ({
    ...line,
    line_no: i === 0 ? line.line_no : nextNo(),
    quantity: q == null ? line.quantity : String(round4(q * p.share)),
    net_amount: round2(line.net_amount * p.share),
    gross_amount: round2(line.gross_amount * p.share),
    project_id: p.project_id,
  }))
  out[0].net_amount = round2(out[0].net_amount + line.net_amount - out.reduce((s, x) => s + x.net_amount, 0))
  out[0].gross_amount = round2(out[0].gross_amount + line.gross_amount - out.reduce((s, x) => s + x.gross_amount, 0))
  return out
}

/** Liczba z tekstu („1 234,5”), null gdy pusta albo niepoprawna. */
export function toNumber(v: unknown): number | null {
  if (v == null || v === '') return null
  const n = Number(String(v).replace(/\s/g, '').replace(',', '.'))
  return Number.isFinite(n) ? n : null
}

/** Wartość netto pozycji WZ: wpisana albo ilość × cena; null gdy WZ nie podaje cen. */
export function wzLineNet(l: {
  net_amount?: number | string | null
  quantity?: number | string | null
  unit_price?: number | string | null
}): number | null {
  const net = toNumber(l.net_amount)
  if (net != null) return Math.round(net * 100) / 100
  const q = toNumber(l.quantity)
  const p = toNumber(l.unit_price)
  return q != null && p != null ? Math.round(q * p * 100) / 100 : null
}

// ─── Porównanie WZ z fakturą ────────────────────────────────────────────────

export type WzIssueCode =
  'qty' | 'value' | 'missing_on_invoice' | 'not_on_wz' | 'supplier_nip' | 'supplier_name' | 'total'

export interface WzIssue {
  code: WzIssueCode
  /** Nazwa towaru / numer WZ, którego dotyczy */
  name?: string
  invoice?: number | null
  wz?: number | null
}

export interface WzCompareRow {
  invoice_line_no: number | null
  invoice_name: string | null
  wz_names: string[]
  invoice_qty: number | null
  wz_qty: number | null
  invoice_net: number | null
  wz_net: number | null
  status: 'ok' | 'qty' | 'value' | 'missing_on_invoice' | 'not_on_wz'
}

export interface WzCheck {
  ok: boolean
  rows: WzCompareRow[]
  issues: WzIssue[]
  invoice_net: number
  /** Suma wartości z WZ (null, gdy WZ nie podają cen) */
  wz_net: number | null
  checked_at: string
}

export interface CompareInvoiceLine {
  line_no: number
  name: string
  quantity: string | number | null
  net_amount: number
}
export interface CompareWzLine {
  name: string
  quantity: number | null
  unit_price?: number | null
  net_amount?: number | null
}
export interface CompareNote {
  number: string
  supplier_nip: string | null
  supplier_name: string | null
  lines: CompareWzLine[]
}

const qtyDiffers = (a: number, b: number) => Math.abs(a - b) > Math.max(0.001, Math.abs(b) * 0.005)
const valueDiffers = (a: number, b: number) => Math.abs(a - b) > Math.max(1, Math.abs(b) * 0.01)

/**
 * Porównuje fakturę z powiązanymi WZ: pozycje (po nazwie), ilości, wartości (gdy WZ podaje ceny) i dostawcę.
 * Rozbieżność ilości albo wartości, towar z WZ bez pozycji na fakturze i inny NIP dostawcy = faktura do sprawdzenia.
 * Pozycja faktury bez WZ (np. transport) to tylko informacja – nie blokuje zgodności.
 */
export function compareWzInvoice(
  invoice: { seller_nip: string | null; seller_name: string | null; net_amount: number; lines: CompareInvoiceLine[] },
  notes: CompareNote[],
  now = new Date().toISOString(),
): WzCheck {
  const issues: WzIssue[] = []
  for (const n of notes) {
    const a = taxDigits(invoice.seller_nip)
    const b = taxDigits(n.supplier_nip)
    if (a && b && a.length === b.length && a !== b) issues.push({ code: 'supplier_nip', name: n.number })
    else if (
      (!a || !b) &&
      n.supplier_name &&
      invoice.seller_name &&
      nameSimilarity(n.supplier_name, invoice.seller_name) < 0.5
    )
      issues.push({ code: 'supplier_name', name: n.number })
  }
  const wzLines = notes.flatMap(n => n.lines)
  // Każda pozycja WZ trafia do najbardziej podobnej pozycji faktury
  const groups = new Map<number, CompareWzLine[]>()
  const unmatched: CompareWzLine[] = []
  for (const wl of wzLines) {
    let best = { s: 0, no: -1 }
    for (const il of invoice.lines) {
      const s = nameSimilarity(il.name, wl.name)
      if (s > best.s) best = { s, no: il.line_no }
    }
    if (best.s >= 0.6) groups.set(best.no, [...(groups.get(best.no) ?? []), wl])
    else unmatched.push(wl)
  }
  const rows: WzCompareRow[] = []
  for (const il of invoice.lines) {
    const g = groups.get(il.line_no)
    const iq = toNumber(il.quantity)
    if (!g) {
      rows.push({
        invoice_line_no: il.line_no,
        invoice_name: il.name,
        wz_names: [],
        invoice_qty: iq,
        wz_qty: null,
        invoice_net: il.net_amount,
        wz_net: null,
        status: 'not_on_wz',
      })
      continue
    }
    const wq = g.every(l => l.quantity != null) ? round4(g.reduce((s, l) => s + Number(l.quantity), 0)) : null
    const nets = g.map(wzLineNet)
    const wn = nets.every(v => v != null) ? Math.round((nets as number[]).reduce((s, v) => s + v, 0) * 100) / 100 : null
    let status: WzCompareRow['status'] = 'ok'
    if (iq != null && wq != null && qtyDiffers(iq, wq)) {
      status = 'qty'
      issues.push({ code: 'qty', name: il.name, invoice: iq, wz: wq })
    } else if (wn != null && valueDiffers(il.net_amount, wn)) {
      status = 'value'
      issues.push({ code: 'value', name: il.name, invoice: il.net_amount, wz: wn })
    }
    rows.push({
      invoice_line_no: il.line_no,
      invoice_name: il.name,
      wz_names: [...new Set(g.map(l => l.name))],
      invoice_qty: iq,
      wz_qty: wq,
      invoice_net: il.net_amount,
      wz_net: wn,
      status,
    })
  }
  for (const wl of unmatched) {
    rows.push({
      invoice_line_no: null,
      invoice_name: null,
      wz_names: [wl.name],
      invoice_qty: null,
      wz_qty: wl.quantity,
      invoice_net: null,
      wz_net: wzLineNet(wl),
      status: 'missing_on_invoice',
    })
    issues.push({ code: 'missing_on_invoice', name: wl.name, wz: wl.quantity })
  }
  const allNets = wzLines.map(wzLineNet)
  const wzNet =
    wzLines.length && allNets.every(v => v != null)
      ? Math.round((allNets as number[]).reduce((s, v) => s + v, 0) * 100) / 100
      : null
  // Suma WZ większa niż faktura (faktura może mieć dodatkowo transport, więc mniejsza suma WZ nie jest błędem)
  if (wzNet != null && wzNet - invoice.net_amount > Math.max(1, invoice.net_amount * 0.01))
    issues.push({ code: 'total', invoice: invoice.net_amount, wz: wzNet })
  return { ok: issues.length === 0, rows, issues, invoice_net: invoice.net_amount, wz_net: wzNet, checked_at: now }
}

// ─── Propozycje WZ dla faktury bez numerów WZ ───────────────────────────────

export interface SuggestNote {
  id: string
  number: string
  issue_date: string | null
  supplier_nip: string | null
  supplier_name: string | null
  lines: CompareWzLine[]
}
export interface WzSuggestion {
  id: string
  number: string
  score: number
  reasons: ('supplier' | 'lines' | 'date' | 'value')[]
}

const dayDiff = (a: string, b: string) =>
  Math.round((Date.parse(a + 'T12:00:00Z') - Date.parse(b + 'T12:00:00Z')) / 86_400_000)

/**
 * WZ, które pasują do faktury bez numerów WZ: ten sam dostawca (NIP, a bez NIP – podobna nazwa),
 * data WZ od 62 dni przed do 3 dni po fakturze, towary o podobnych nazwach i wartość nie większa niż faktura.
 * Zwraca propozycje od najlepszej (wynik 0..1, od 0,55).
 */
export function suggestWzForInvoice(
  invoice: {
    seller_nip: string | null
    seller_name: string | null
    issue_date: string | null
    net_amount: number
    lines: { name: string }[]
  },
  notes: SuggestNote[],
): WzSuggestion[] {
  const out: WzSuggestion[] = []
  for (const n of notes) {
    const a = taxDigits(invoice.seller_nip)
    const b = taxDigits(n.supplier_nip)
    let supplier = false
    if (a && b && a.length === b.length) {
      if (a !== b) continue
      supplier = true
    } else if (n.supplier_name && invoice.seller_name) {
      if (nameSimilarity(n.supplier_name, invoice.seller_name) < 0.5) continue
      supplier = true
    }
    let dateScore = 0.5
    if (n.issue_date && invoice.issue_date) {
      const d = dayDiff(invoice.issue_date, n.issue_date)
      if (d < -3 || d > 62) continue
      dateScore = d <= 31 ? 1 : 0.6
    }
    const named = n.lines.filter(l => l.name)
    const hit = named.filter(l => invoice.lines.some(il => nameSimilarity(il.name, l.name) >= 0.6)).length
    const lineScore = named.length ? hit / named.length : 0
    const nets = named.map(wzLineNet)
    const wzNet = named.length && nets.every(v => v != null) ? (nets as number[]).reduce((s, v) => s + v, 0) : null
    if (wzNet != null && wzNet - invoice.net_amount > Math.max(1, invoice.net_amount * 0.01)) continue
    const valueOk = wzNet != null && wzNet > 0
    const score = round4(0.35 * (supplier ? 1 : 0) + 0.4 * lineScore + 0.15 * dateScore + 0.1 * (valueOk ? 1 : 0))
    if (score < 0.55) continue
    const reasons: WzSuggestion['reasons'] = []
    if (supplier) reasons.push('supplier')
    if (lineScore >= 0.5) reasons.push('lines')
    if (dateScore === 1) reasons.push('date')
    if (valueOk) reasons.push('value')
    out.push({ id: n.id, number: n.number, score, reasons })
  }
  return out.sort((x, y) => y.score - x.score)
}

// ─── Rejestr: stan rozliczenia WZ i koszt „czeka na fakturę” ─────────────────

export type WzState = 'open' | 'to_approve' | 'settled'

/** Nierozliczona (bez faktury), do zatwierdzenia (faktura jest, księgowa nie zatwierdziła), rozliczona. */
export function wzState(note: { invoice_id: string | null; invoice?: { wz_status?: string | null } | null }): WzState {
  if (!note.invoice_id) return 'open'
  return note.invoice?.wz_status === 'approved' ? 'settled' : 'to_approve'
}

/**
 * Koszt materiału z WZ, które jeszcze czekają na fakturę, po projektach (netto).
 * Tylko WZ bez faktury: po powiązaniu z fakturą koszt liczy się wyłącznie z faktury (bez podwójnego liczenia).
 */
export function wzAccrualByProject(
  rows: {
    project_id: string | null
    quantity: number | null
    unit_price?: number | null
    net_amount?: number | null
    invoice_id: string | null
  }[],
): Map<string, { net: number; lines: number; unpriced: number }> {
  const out = new Map<string, { net: number; lines: number; unpriced: number }>()
  for (const r of rows) {
    if (r.invoice_id || !r.project_id) continue
    const v = wzLineNet(r)
    const cur = out.get(r.project_id) ?? { net: 0, lines: 0, unpriced: 0 }
    cur.lines++
    if (v == null) cur.unpriced++
    else cur.net = Math.round((cur.net + v) * 100) / 100
    out.set(r.project_id, cur)
  }
  return out
}

/** Dzieli pozycję WZ na kilka projektów według procentów (ilość i wartość proporcjonalnie). */
export function splitWzLine<T extends { quantity: string; net_amount?: string; project_id: string | null }>(
  line: T,
  shares: { project_id: string | null; percent: number }[],
): T[] {
  const valid = shares.filter(s => s.percent > 0)
  const total = valid.reduce((s, x) => s + x.percent, 0)
  if (!valid.length || total <= 0) return [line]
  const q = toNumber(line.quantity)
  const v = toNumber(line.net_amount)
  const fmt = (n: number) => String(round4(n)).replace('.', ',')
  const parts = valid.map(s => ({
    ...line,
    project_id: s.project_id,
    quantity: q == null ? line.quantity : fmt((q * s.percent) / total),
    ...(line.net_amount !== undefined
      ? {
          net_amount:
            v == null ? line.net_amount : String(Math.round(((v * s.percent) / total) * 100) / 100).replace('.', ','),
        }
      : {}),
  }))
  // Reszta z zaokrągleń do ostatniej części, żeby suma ilości się zgadzała
  if (q != null) {
    const rest = round4(q - parts.slice(0, -1).reduce((s, p) => s + (toNumber(p.quantity) ?? 0), 0))
    parts[parts.length - 1].quantity = fmt(rest)
  }
  if (v != null && line.net_amount !== undefined) {
    const rest = Math.round((v - parts.slice(0, -1).reduce((s, p) => s + (toNumber(p.net_amount) ?? 0), 0)) * 100) / 100
    parts[parts.length - 1].net_amount = String(rest).replace('.', ',')
  }
  return parts
}

/** Cyfry numeru podatkowego (NIP / DIČ / ЄДРПОУ) do porównania dostawcy; pusty = nie porównujemy. */
export function taxDigits(v: string | null | undefined): string {
  return String(v ?? '').replace(/\D+/g, '')
}

/** Ten sam dostawca, gdy oba numery są znane i tego samego rodzaju; nieznany numer nie blokuje powiązania. */
export function sameSupplier(a: string | null | undefined, b: string | null | undefined): boolean {
  const x = taxDigits(a)
  const y = taxDigits(b)
  // Brak numeru albo różne rodzaje numerów (np. DIČ 10 cyfr i IČO 8 cyfr) nie blokują powiązania
  if (!x || !y || x.length !== y.length) return true
  return x === y
}

/** Granice miesiąca RRRR-MM → [od, do) jako daty ISO. */
export function monthRange(month: string): { from: string; to: string } | null {
  const m = /^(\d{4})-(\d{2})$/.exec(month)
  if (!m) return null
  const y = Number(m[1])
  const mo = Number(m[2])
  if (mo < 1 || mo > 12) return null
  const next = mo === 12 ? `${y + 1}-01` : `${y}-${String(mo + 1).padStart(2, '0')}`
  return { from: `${m[1]}-${m[2]}-01`, to: `${next}-01` }
}
