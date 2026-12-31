/**
 * MiSKA: wyszukiwanie pozycji faktur zakupowych (KSeF) po treści, np. „rigips”, „płyta GK”, „wkręty”.
 * Część bez zależności serwerowych (testowalna). Pobieranie danych: lib/si-msk/line-search.ts.
 */
import { APP_LOCALE } from '@/lib/country'
import type { FaLine } from '@/lib/ksef/fa-xml'
import { normalizeName, pln } from '@/lib/si-msk/purchases-core'
import { round2 } from '@/lib/utils'

export interface LineInvoice {
  id: string
  invoice_number: string | null
  seller_name: string | null
  issue_date: string
  currency: string | null
  project_id: string | null
  /** Faktura podzielona na pozycje: projekt wg numeru pozycji. */
  lineProjects?: Map<number, string | null>
  lines: FaLine[]
}

export interface FoundLine {
  inv: LineInvoice
  name: string
  unit: string
  qty: number
  net: number
  gross: number
  project_id: string | null
  /** -1: wiersz „przed korektą” (odejmowany), 1: zwykły wiersz albo „po korekcie”. */
  sign: 1 | -1
}

const r4 = (n: number) => Math.round(n * 10000) / 10000

function toNum(v: string | undefined | null): number | null {
  if (v == null || v === '') return null
  const n = Number(String(v).replace(/\s/g, '').replace(',', '.'))
  return Number.isFinite(n) ? n : null
}

function rateOf(rate: string | undefined): number {
  const n = Number(String(rate ?? '').replace(',', '.'))
  return Number.isFinite(n) && n > 0 ? n / 100 : 0
}

/**
 * Wzorzec do wstępnego filtrowania w bazie (ILIKE na treści XML). Litery, które mogą mieć
 * polski odpowiednik (a, c, e, l, n, o, s, z) i same polskie litery zamieniamy na „_”
 * (dowolny znak), a spacje i interpunkcję na „%”. Dokładne dopasowanie robi `lineMatches`.
 */
export function prefilterPattern(query: string): string {
  let out = ''
  for (const ch of query.trim().toLowerCase()) {
    if (/[acelnoszxąćęłńóśźż]/.test(ch)) out += '_'
    else if (/[a-z0-9]/.test(ch)) out += ch
    else if (!out.endsWith('%')) out += '%'
  }
  return `%${out.replace(/^%+|%+$/g, '')}%`
}

/** Czy nazwa pozycji zawiera szukaną frazę (bez wielkości liter, polskich znaków, spacji i interpunkcji). */
export function lineMatches(query: string, name: string): boolean {
  const q = normalizeName(query)
  return !!q && normalizeName(name).includes(q)
}

/** Pozycje faktur pasujące do frazy. Faktury korygujące: wiersze „przed” odejmujemy, „po” dodajemy. */
export function findLines(invoices: LineInvoice[], query: string): FoundLine[] {
  const out: FoundLine[] = []
  for (const inv of invoices) {
    inv.lines.forEach((l, i) => {
      if (!lineMatches(query, l.name)) return
      const r = rateOf(l.rate)
      const qty = toNum(l.qty) ?? 0
      let net = toNum(l.net)
      let gross = toNum(l.gross)
      if (net == null && gross != null) net = gross / (1 + r)
      if (net == null) {
        const unitNet = toNum(l.unitNet)
        const unitGross = toNum(l.unitGross)
        if (unitNet != null) net = unitNet * (qty || 1)
        else if (unitGross != null) {
          gross = unitGross * (qty || 1)
          net = gross / (1 + r)
        }
      }
      net = net ?? 0
      gross = gross ?? net * (1 + r)
      const no = Math.floor(Number(l.no)) || i + 1
      const project_id = inv.lineProjects?.size ? (inv.lineProjects.get(no) ?? null) : inv.project_id
      out.push({
        inv,
        name: l.name.replace(/\s+/g, ' ').trim(),
        unit: (l.unit ?? '').trim() || 'szt.',
        qty,
        net,
        gross,
        project_id,
        sign: l.before ? -1 : 1,
      })
    })
  }
  return out
}

function group(lines: FoundLine[], key: (l: FoundLine) => string) {
  const m = new Map<string, { net: number; gross: number; count: number; ids: Set<string> }>()
  for (const l of lines) {
    const k = key(l)
    const g = m.get(k) ?? { net: 0, gross: 0, count: 0, ids: new Set<string>() }
    g.net += l.sign * l.net
    g.gross += l.sign * l.gross
    if (l.sign > 0) g.count++
    g.ids.add(l.inv.id)
    m.set(k, g)
  }
  return [...m.entries()].map(([k, g]) => ({
    key: k,
    net: round2(g.net),
    gross: round2(g.gross),
    count: g.count,
    invoices: g.ids.size,
  }))
}

const qtyText = (n: number) => r4(n).toLocaleString(APP_LOCALE, { maximumFractionDigits: 4 })

/** Wynik dla modelu: liczba pozycji i faktur, ilości wg jednostek, netto/brutto, dostawcy, miesiące, projekty, lista pozycji. */
export function describeLines(
  found: FoundLine[],
  f: { query: string; from: string; to: string; seller?: string | null },
  coverage: { invoices: number; withoutContent: number },
  projects: Map<string, string>,
): string {
  const head = [
    `Szukana fraza w nazwie pozycji: „${f.query}” (bez wielkości liter i polskich znaków)`,
    `Zakres: faktury zakupowe z KSeF (zakładka Zakupy), data wystawienia ${f.from} – ${f.to}`,
    f.seller ? `Dostawca: pasujący do „${f.seller}”` : 'Dostawca: wszyscy',
    coverage.withoutContent
      ? `Uwaga: przeszukano treść ${coverage.invoices - coverage.withoutContent} z ${coverage.invoices} faktur w tym zakresie. ` +
        `${coverage.withoutContent} faktur nie ma jeszcze pobranej treści (pozycji) z KSeF – aplikacja właśnie pobiera ją w tle (i co noc), ` +
        'więc wynik może być niepełny. Powiedz to użytkownikowi.'
      : `Przeszukano treść wszystkich ${coverage.invoices} faktur w tym zakresie.`,
  ]
  if (!found.length) return [...head, 'Wynik: brak pozycji z tą frazą (0 pozycji, 0,00 грн).'].join('\n')

  const pl = found.filter(l => !l.inv.currency || l.inv.currency === 'UAH')
  const foreign = found.filter(l => l.inv.currency && l.inv.currency !== 'UAH')
  const regular = pl.filter(l => l.sign > 0)
  const sum = (k: 'net' | 'gross') => round2(pl.reduce((n, l) => n + l.sign * l[k], 0))
  const lines = [
    ...head,
    `Wynik: ${regular.length} pozycji na ${new Set(pl.map(l => l.inv.id)).size} fakturach, netto ${pln(sum('net'))}, brutto ${pln(sum('gross'))}`,
  ]
  if (pl.some(l => l.sign < 0)) {
    lines.push(
      'Faktury korygujące: wiersze „przed korektą” odjęto, „po korekcie” dodano – w sumach jest tylko różnica z korekty; liczba pozycji nie liczy wierszy „przed”.',
    )
  }
  const units = new Map<string, number>()
  for (const l of pl) units.set(l.unit, (units.get(l.unit) ?? 0) + l.sign * l.qty)
  lines.push(`Ilość razem: ${[...units.entries()].map(([u, q]) => `${qtyText(q)} ${u}`).join(', ')}`)
  if (foreign.length) {
    const byCur = new Map<string, { net: number; n: number }>()
    for (const l of foreign) {
      const g = byCur.get(l.inv.currency!) ?? { net: 0, n: 0 }
      g.net += l.sign * l.net
      if (l.sign > 0) g.n++
      byCur.set(l.inv.currency!, g)
    }
    lines.push(
      `Poza tym pozycje w walutach obcych (nie wliczone wyżej): ${[...byCur.entries()].map(([c, g]) => `${g.n} poz., netto ${pln(round2(g.net), c)}`).join('; ')}`,
    )
  }

  const sellers = group(pl, l => l.inv.seller_name ?? 'bez nazwy').sort((a, b) => b.net - a.net)
  lines.push('', 'Wg dostawców:')
  for (const s of sellers.slice(0, 15))
    lines.push(`- ${s.key}: ${s.count} poz. na ${s.invoices} fakturach, netto ${pln(s.net)}, brutto ${pln(s.gross)}`)
  const months = group(pl, l => l.inv.issue_date.slice(0, 7)).sort((a, b) => a.key.localeCompare(b.key))
  lines.push('', 'Wg miesięcy:')
  for (const m of months.slice(-24))
    lines.push(
      `- ${m.key.slice(5, 7)}.${m.key.slice(0, 4)}: ${m.count} poz., netto ${pln(m.net)}, brutto ${pln(m.gross)}`,
    )
  const prj = group(pl, l => (l.project_id && projects.get(l.project_id)) || 'bez projektu').sort(
    (a, b) => b.net - a.net,
  )
  lines.push('', 'Wg projektów:')
  for (const p of prj.slice(0, 15))
    lines.push(`- ${p.key}: ${p.count} poz., netto ${pln(p.net)}, brutto ${pln(p.gross)}`)
  const products = new Map<string, { qty: number; unit: string; net: number; n: number }>()
  for (const l of pl) {
    const k = `${l.name}|${l.unit}`
    const g = products.get(k) ?? { qty: 0, unit: l.unit, net: 0, n: 0 }
    g.qty += l.sign * l.qty
    g.net += l.sign * l.net
    if (l.sign > 0) g.n++
    products.set(k, g)
  }
  const prod = [...products.entries()].sort((a, b) => b[1].net - a[1].net)
  lines.push('', 'Wg nazwy pozycji:')
  for (const [k, g] of prod.slice(0, 25))
    lines.push(`- ${k.split('|')[0]}: ${g.n} poz., ${qtyText(g.qty)} ${g.unit}, netto ${pln(round2(g.net))}`)
  if (prod.length > 25) lines.push(`- … i ${prod.length - 25} innych nazw`)

  if (regular.length <= 30) {
    lines.push('', 'Pozycje:')
    for (const l of pl.sort((a, b) => a.inv.issue_date.localeCompare(b.inv.issue_date))) {
      lines.push(
        `- ${l.inv.issue_date} ${l.inv.invoice_number ?? ''} (${l.inv.seller_name ?? 'bez nazwy'}): ${l.name}, ${qtyText(l.qty)} ${l.unit}, netto ${pln(round2(l.net))}${l.sign < 0 ? ' – stan przed korektą (odjęty)' : ''}`,
      )
    }
  }
  return lines.join('\n')
}

/**
 * Pytanie o pozycje faktur po nazwie towaru (WhatsApp kieruje je od razu do MiSKi).
 * Np. „policz pozycje z faktur ze słowem rigips”, „ile kupiliśmy płyt GK”, „faktury zawierające wkręty”.
 */
export function isLineQuestion(text: string): boolean {
  const t = text.toLowerCase().replace(/ł/g, 'l').normalize('NFD').replace(/[̀-ͯ]/g, '')
  return (
    /\bpozycj\w*\b.*\b(faktur|zakup)/.test(t) ||
    /\b(faktur|zakup)\w*\b.*\bpozycj/.test(t) ||
    /\b(zawierajac\w*|ze slowem|z nazwa|ze fraza)\b/.test(t) ||
    /\bile\b.*\b(kupil\w*|zakupil\w*|kupion\w*)\b/.test(t)
  )
}
