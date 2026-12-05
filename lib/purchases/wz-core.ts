/**
 * WZ otrzymane od dostawców (dokumenty wydania): wspólne, czyste funkcje bez bazy.
 *
 * - wzKey: numer WZ sprowadzony do klucza porównania (wielkie litery, bez spacji i znaków, bez przedrostka „WZ”),
 *   żeby „WZ 12/2026”, „WZ/12/2026” i „12/2026” z pola faktury były tym samym dokumentem,
 * - extractWzNumbers: numery WZ z tekstu faktury (pole KSeF Fa/WZ, uwagi, opisy pozycji),
 * - matchInvoiceLines: projekty z pozycji WZ przeniesione na pozycje faktury (po nazwie towaru).
 */
import { WZ_COUNTRY } from './wz-country'

export interface WzLine {
  line_no: number
  name: string
  quantity: number | null
  unit: string | null
  project_id: string | null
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
  const kw = [...cfg.keywords].sort((a, b) => b.length - a.length).map(escapeRe).join('|')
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
        const cleaned = words.map(w => w.replace(/^[:#№]+|[:]+$/g, '')).filter(w => w && !SKIP.test(upper(w).replace(/\.$/, '')))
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

export interface LineMatch {
  line_no: number
  project_id: string | null
  /** z której WZ i pozycji przyszedł projekt (null = nie znaleziono pozycji) */
  source: 'line' | 'single_project' | null
}

/**
 * Projekty z pozycji WZ na pozycje faktury:
 * 1. pozycja faktury o tej samej / podobnej nazwie co pozycja WZ (podobieństwo ≥ 0,6) dostaje jej projekt,
 * 2. gdy wszystkie opisane pozycje WZ mają jeden projekt – każda pozycja faktury dostaje ten projekt
 *    (np. faktura zbiorcza z innymi nazwami albo transport),
 * 3. w pozostałych przypadkach pozycja zostaje bez projektu (pokaże się w raporcie „Nieopisane”).
 */
export function matchInvoiceLines(invoiceLines: InvoiceLineRef[], wzLines: Pick<WzLine, 'name' | 'project_id'>[]): LineMatch[] {
  const described = wzLines.filter(l => l.project_id)
  const projects = [...new Set(described.map(l => l.project_id as string))]
  const single = projects.length === 1 ? projects[0] : null
  return invoiceLines.map(il => {
    let best: { score: number; project: string | null } = { score: 0, project: null }
    for (const wl of wzLines) {
      const s = nameSimilarity(il.name, wl.name)
      if (s > best.score) best = { score: s, project: wl.project_id }
    }
    if (best.score >= 0.6 && best.project) return { line_no: il.line_no, project_id: best.project, source: 'line' as const }
    if (single) return { line_no: il.line_no, project_id: single, source: 'single_project' as const }
    return { line_no: il.line_no, project_id: null, source: null }
  })
}

/** Jeden projekt dla całej faktury (wszystkie pozycje mają ten sam), inaczej null. */
export function wholeInvoiceProject(matches: LineMatch[]): string | null {
  const ps = new Set(matches.map(m => m.project_id))
  if (ps.size !== 1) return null
  return [...ps][0] ?? null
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
