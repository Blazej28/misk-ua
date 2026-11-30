/**
 * Czyste funkcje dla faktur z protokołu (bez bazy) — łatwe do testów:
 * dopasowanie nazw kontrahentów i budów, stawka VAT z historii, podsumowanie dla WhatsAppa.
 */

const LEGAL = new Set([
  'sp', 'z', 'o', 'oo', 'spolka', 'spolka', 'ograniczona', 'odpowiedzialnoscia', 'sa', 'sk', 'ska', 'spj', 'jawna',
  'komandytowa', 'akcyjna', 'cywilna', 'sc', 'ppuh', 'phu', 'fhu', 'puh', 'firma', 'uslugi', 'uslugowa', 'handlowa',
  'budowa', 'inwestycja', 'obiekt', 'osiedle', 'projekt', 'i', 'w', 'na', 'do', 'ul',
])

export function nameTokens(s: string | null | undefined): string[] {
  return String(s ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ł/g, 'l')
    .replace(/[^a-z0-9]+/g, ' ')
    .split(' ')
    .filter(t => t.length >= 2 && !LEGAL.has(t))
}

/** Podobieństwo nazw 0..1: jaka część słów krótszej nazwy występuje w dłuższej. */
export function nameScore(a: string | null | undefined, b: string | null | undefined): number {
  const x = [...new Set(nameTokens(a))]
  const y = [...new Set(nameTokens(b))]
  if (!x.length || !y.length) return 0
  const [short, long] = x.length <= y.length ? [x, y] : [y, x]
  const set = new Set(long)
  const hit = short.filter(t => set.has(t)).length
  return hit / short.length
}

/** Jedyny projekt, którego wszystkie słowa nazwy występują w tekście (np. w opisie pozycji faktury); inaczej null. */
export function projectNamedIn<P extends { name: string | null }>(projects: P[], text: string): P | null {
  const words = new Set(nameTokens(text))
  const hits = projects.filter(p => {
    const t = nameTokens(p.name)
    return t.length > 0 && t.every(w => words.has(w))
  })
  return hits.length === 1 ? hits[0] : null
}

export const normContract = (s: string | null | undefined) =>
  String(s ?? '')
    .toLowerCase()
    .replace(/^(umowa|zlecenie)\s*(nr|numer)?\.?\s*:?\s*/i, '')
    .replace(/[^a-z0-9]/g, '')

/** Stawka VAT z kwot netto/VAT (np. z faktur pobranych z KSeF): 23, 8, 5, 0 albo null, gdy nie pasuje. */
export function vatRateFromAmounts(net: number | null | undefined, vat: number | null | undefined): number | null {
  const n = Number(net)
  const v = Number(vat)
  if (!Number.isFinite(n) || !Number.isFinite(v) || n <= 0) return null
  const pct = (v / n) * 100
  for (const r of [23, 8, 5, 0]) if (Math.abs(pct - r) < 0.6) return r
  return null
}

/** Najczęstsza wartość (przy remisie — pierwsza, czyli najnowsza). */
export function mostCommon<T>(values: T[]): T | null {
  const counts = new Map<T, number>()
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1)
  let best: T | null = null
  let bestN = 0
  for (const v of values) {
    const n = counts.get(v)!
    if (n > bestN) {
      best = v
      bestN = n
    }
  }
  return best
}

export const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(to + 'T12:00:00Z') - Date.parse(from + 'T12:00:00Z')) / 86_400_000)

export function addDays(date: string, days: number): string {
  const d = new Date(date + 'T12:00:00Z')
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

/** Dzisiejsza data w Polsce (YYYY-MM-DD). */
export function todayPl(now = new Date()): string {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Warsaw' }).format(now)
}

/** Adres z Białej Listy: "UL. PROSTA 1, 00-001 WARSZAWA" → ulica, kod, miasto. */
export function splitAddress(a: string | null | undefined): { address: string | null; postal_code: string | null; city: string | null } {
  const s = String(a ?? '').trim()
  if (!s) return { address: null, postal_code: null, city: null }
  const m = s.match(/^(.*?),?\s*(\d{2}-\d{3})\s+(.+)$/)
  if (!m) return { address: s, postal_code: null, city: null }
  return { address: m[1].replace(/,\s*$/, '').trim() || null, postal_code: m[2], city: m[3].trim() }
}

export const plDate = (iso: string | null | undefined) => (iso ? iso.slice(0, 10).split('-').reverse().join('.') : '—')
export const plMoney = (n: number, currency = 'PLN') =>
  `${n.toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).replace(/ /g, ' ')} ${currency === 'PLN' ? 'zł' : currency}`

/** Powyżej tej kwoty brutto faktura za usługi budowlane (zał. 15 do ustawy o VAT) musi mieć „mechanizm podzielonej płatności”. */
export const MPP_THRESHOLD = 15_000

/**
 * Nazwa nowego projektu z protokołu, gdy budowy nie ma na liście projektów:
 * nazwa budowy / obiektu, potem adres budowy, na końcu numer umowy. Bez danych → null.
 */
export function projectNameFromProtocol(r: { site?: string | null; site_address?: string | null; contract_number?: string | null }): string | null {
  const clean = (s: string | null | undefined) =>
    (s ?? '')
      .replace(/\s+/g, ' ')
      .replace(/^(budowa|inwestycja|obiekt|projekt)\s*[:\-–]?\s*/i, '')
      .replace(/^["„”']+|["„”']+$/g, '')
      .trim()
      .slice(0, 200)
  const site = clean(r.site)
  if (site) return site
  const addr = clean(r.site_address)
  if (addr) return addr
  const contract = clean(r.contract_number)
  return contract ? `Umowa ${contract}`.slice(0, 200) : null
}

export interface DraftSummary {
  invoiceId: string
  companyName: string
  buyerName: string | null
  buyerNip: string | null
  items: { name: string; unit: string; quantity: number; unit_price: number; net: number; vat_rate: string }[]
  net: number
  vat: number
  gross: number
  currency: string
  saleDate: string | null
  dueDate: string | null
  dueDays: number | null
  splitPayment: boolean
  projectName: string | null
  /** Jak rozpoznano projekt (np. „po numerze umowy”) */
  projectHow: string | null
  /** Aktywne projekty firmy do wyboru, gdy żadnego nie rozpoznano */
  projectOptions: string[]
  /** Nazwa projektu / budowy z protokołu, której nie ma na liście projektów (propozycja założenia) */
  projectSuggestion?: string | null
  nextNumber: string | null
  warnings: string[]
  link: string
}

export function formatDraftForWhatsApp(s: DraftSummary): string {
  const rates = [...new Set(s.items.map(i => i.vat_rate))]
  const lines = [
    `🧾 *Szkic faktury z protokołu* – ${s.companyName}`,
    `Nabywca: ${s.buyerName ?? '❓ nieznany'}${s.buyerNip ? `, NIP ${s.buyerNip}` : ''}`,
    ...s.items.slice(0, 6).map(i => `• ${i.name} – ${i.quantity.toLocaleString('pl-PL')} ${i.unit} × ${plMoney(i.unit_price, s.currency)}`),
    ...(s.items.length > 6 ? [`• … i ${s.items.length - 6} kolejnych pozycji`] : []),
    `Netto ${plMoney(s.net, s.currency)} · VAT ${rates.map(r => (/^\d+$/.test(r) ? `${r}%` : r)).join('/')} ${plMoney(s.vat, s.currency)} · *Brutto ${plMoney(s.gross, s.currency)}*`,
    `Data sprzedaży ${plDate(s.saleDate)} · termin płatności ${plDate(s.dueDate)}${s.dueDays !== null ? ` (${s.dueDays} dni)` : ''}${s.splitPayment ? ' · MPP' : ''}`,
    s.projectName
      ? `Projekt: *${s.projectName}*${s.projectHow ? ` (rozpoznany ${s.projectHow})` : ''}`
      : s.projectSuggestion
        ? `Projekt: ❓ budowy „${s.projectSuggestion}” nie ma na liście projektów – załóż ją odpisując *PROJEKT NOWY ${s.projectSuggestion}*`
        : `Projekt: ❓ nie rozpoznałem${s.projectOptions.length ? ` – Twoje projekty: ${s.projectOptions.join(', ')}` : ''}`,
    ...(s.nextNumber ? [`Numer po wystawieniu: ${s.nextNumber}`] : []),
    ...s.warnings.filter(w => !(s.projectSuggestion && w.startsWith('Nie znalazłem projektu'))).map(w => `⚠️ ${w}`),
    '',
    'Odpisz:',
    '*TAK* – wystawię fakturę i wyślę do KSeF',
    '*TAK BEZ KSEF* – tylko wystawię',
    '*NIE* – usunę szkic',
    s.projectName
      ? 'Zmiana projektu: *PROJEKT nazwa*, *PROJEKT NOWY nazwa* albo *PROJEKT BRAK*'
      : 'Przypisz projekt: *PROJEKT nazwa* albo załóż nowy: *PROJEKT NOWY nazwa*',
    'Poprawki: *VAT 23*, *TERMIN 30* (dni) albo w aplikacji:',
    s.link,
  ]
  return lines.join('\n')
}

export type ProtocolReply =
  | { kind: 'issue'; ksef: boolean }
  | { kind: 'cancel' }
  | { kind: 'vat'; rate: string }
  | { kind: 'due'; days: number }
  | { kind: 'project'; name: string | null; create: boolean }

/** Odpowiedź na szkic: TAK / TAK BEZ KSEF / NIE / VAT 8 / TERMIN 30. Tekst po normalizacji (małe litery, bez ogonków). */
export function parseProtocolReply(normalized: string): ProtocolReply | null {
  const t = normalized.replace(/[.!,]+$/g, '').trim()
  if (/^(tak|ok|okej|wystaw|wystawiaj|zatwierdzam|zatwierdz|potwierdzam|akceptuje|tak wystaw)( (faktur[eay]?|prosze|wystaw))?( bez ksef)?$/.test(t))
    return { kind: 'issue', ksef: !/bez ksef/.test(t) }
  if (/^(nie|anuluj|usun|odrzuc|nie wystawiaj)( (szkic|fakture|faktury))?$/.test(t)) return { kind: 'cancel' }
  const vat = t.match(/^(?:vat|stawka(?: vat)?)\s*:?\s*(23|8|5|0|zw)\s*%?$/)
  if (vat) return { kind: 'vat', rate: vat[1] === '0' ? '0 KR' : vat[1] }
  const due = t.match(/^(?:termin|termin platnosci|platnosc)\s*:?\s*(\d{1,3})\s*(?:dni|dzien)?$/)
  if (due && Number(due[1]) <= 365) return { kind: 'due', days: Number(due[1]) }
  const proj = t.match(/^projekt\s*:?\s*(.+)$/)
  if (proj) {
    const rest = proj[1].trim()
    if (/^(brak|bez projektu|zaden|usun|nie)$/.test(rest)) return { kind: 'project', name: null, create: false }
    const created = rest.match(/^(?:nowy|dodaj|utworz|zaloz)\s*:?\s*(.+)$/)
    if (created) return { kind: 'project', name: created[1].trim(), create: true }
    return { kind: 'project', name: rest, create: false }
  }
  return null
}
