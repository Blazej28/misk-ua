/**
 * Ta sama osoba w Kadrach i na fakturach kosztowych (oraz dwa razy w Kadrach).
 *
 * Przypadek z życia: zleceniobiorczyni dostawała wypłaty z umowy zlecenia (Kadry), a za tę samą pracę
 * wystawiała też faktury przez KSeF, które opłacał ktoś inny. Nikt tego nie połączył.
 *
 * Tu są wyłącznie czyste funkcje (bez bazy): normalizacja imion i nazwisk (także cyrylica ↔ łacinka),
 * dopasowanie osoby z Kadr do sprzedawcy z faktury (NIP, PESEL, numer rachunku, imię i nazwisko)
 * oraz wykrywanie duplikatów osób w Kadrach. Serwer: ./server.ts.
 */

export type PersonKind = 'attendance' | 'employee'
export type MatchKind = 'nip' | 'pesel' | 'account' | 'name'
export type Strength = 'sure' | 'likely'

export interface HrPerson {
  kind: PersonKind
  id: string
  first_name: string
  last_name: string
  pesel?: string | null
  nip?: string | null
  bank_account?: string | null
  contract_type?: string | null
  active?: boolean | null
  archived?: boolean
}

export interface PurchaseInvoiceLite {
  id: string
  seller_nip: string | null
  seller_name: string | null
  gross_amount?: number | string | null
  issue_date?: string | null
}

/** Wyjście z wyciągu (przelew wychodzący) – do numerów rachunków osób. */
export interface OutgoingTx {
  id: string
  counterparty_name: string | null
  counterparty_account: string | null
  title?: string | null
}

const CYR: Record<string, string> = {
  а: 'a',
  б: 'b',
  в: 'v',
  г: 'h',
  ґ: 'g',
  д: 'd',
  е: 'e',
  є: 'ie',
  ж: 'zh',
  з: 'z',
  и: 'y',
  і: 'i',
  ї: 'i',
  й: 'i',
  к: 'k',
  л: 'l',
  м: 'm',
  н: 'n',
  о: 'o',
  п: 'p',
  р: 'r',
  с: 's',
  т: 't',
  у: 'u',
  ф: 'f',
  х: 'kh',
  ц: 'ts',
  ч: 'ch',
  ш: 'sh',
  щ: 'shch',
  ь: '',
  ъ: '',
  ю: 'iu',
  я: 'ia',
  ы: 'y',
  э: 'e',
  ё: 'e',
  ў: 'u',
}

/** Małe litery, bez ogonków i znaków, cyrylica przepisana na łacinkę. */
export function normText(s: string | null | undefined): string {
  return (s ?? '')
    .toLowerCase()
    .replace(/[Ѐ-ӿ]/g, ch => CYR[ch] ?? '')
    .replace(/ł/g, 'l')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * „Szkielet” słowa – różne zapisy tego samego imienia/nazwiska dają ten sam wynik:
 * Ołena/Olena/Олена, Kowalenko/Kovalenko/Коваленко, Mykhailo/Mychajło/Михайло, Serhii/Sergij/Сергій.
 */
export function skeleton(word: string): string {
  return normText(word)
    .replace(/\s+/g, '')
    .replace(/shch|szcz/g, 's')
    .replace(/kh|ch|h/g, 'h')
    .replace(/sh|sz|ś/g, 's')
    .replace(/zh|rz|ż|ź/g, 'z')
    .replace(/ts|cz|c/g, 'c')
    .replace(/w/g, 'v')
    .replace(/g/g, 'h')
    .replace(/[yj]/g, 'i')
    .replace(/ii+/g, 'i')
    .replace(/(.)\1+/g, '$1')
}

/**
 * Słowa nazwy po normalizacji. Te same nazwy sprzedawców i odbiorców przelewów porównujemy z każdą osobą z Kadr
 * (faktury × osoby, przelewy × osoby), a normalizacja jest kosztowna – wynik pamiętamy (firma z 300
 * osobami i 40 tys. faktur liczyła się ponad 100 s, ponad limit crona). Pamięć ograniczona: po TOKENS_MAX czyszczona.
 */
const TOKENS_MAX = 20_000
const tokensCache = new Map<string, { list: readonly string[]; set: ReadonlySet<string> }>()
function tokensOf(s: string | null | undefined) {
  const key = s ?? ''
  let t = tokensCache.get(key)
  if (!t) {
    const list = Object.freeze(
      normText(key)
        .split(' ')
        .filter(w => w.length >= 2)
        .map(skeleton),
    )
    t = { list, set: new Set(list) }
    if (tokensCache.size >= TOKENS_MAX) tokensCache.clear()
    tokensCache.set(key, t)
  }
  return t
}
const nameTokens = (s: string | null | undefined): readonly string[] => tokensOf(s).list

/**
 * Czy nazwa sprzedawcy zawiera imię i nazwisko osoby (kolejność dowolna, np. „KOVALENKO OLENA USŁUGI”).
 * Nazwisko dwuczłonowe (Kowalska-Nowak): wystarczy jeden człon, ale imię musi być.
 */
export function nameMatches(sellerName: string | null | undefined, first: string, last: string): boolean {
  const seller = tokensOf(sellerName).set
  if (!seller.size) return false
  const firsts = nameTokens(first)
  const lasts = nameTokens(last).filter(t => t.length >= 3)
  if (!firsts.length || !lasts.length) return false
  return seller.has(firsts[0]) && lasts.some(t => seller.has(t))
}

/** Klucz osoby po imieniu i nazwisku (do duplikatów w Kadrach). */
export function personNameKey(first: string, last: string): string {
  const f = nameTokens(first)[0] ?? ''
  const l = nameTokens(last).join('')
  return f && l ? `${l}|${f}` : ''
}

/** Same cyfry (NIP / PESEL / РНОКПП / IČO …); prefiks kraju (PL, SK) odpada. */
export function cleanId(v: string | null | undefined): string {
  return (v ?? '')
    .toUpperCase()
    .replace(/^[A-Z]{2}(?=\d)/, '')
    .replace(/\D/g, '')
}

/** Numer rachunku bez spacji; IBAN PL… i krajowy 26 cyfr porównujemy po samych cyfrach (ostatnie 26). */
export function cleanAccount(v: string | null | undefined): string {
  const s = (v ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '')
  if (s.length < 10) return ''
  const digits = s.replace(/^[A-Z]{2}/, '')
  return /^\d+$/.test(digits) ? digits.slice(-26) : s
}

export interface InvoiceOverlap {
  person: HrPerson
  /** Klucz sprzedawcy: nip:… albo name:… (do „to w porządku” na stałe dla tej pary). */
  otherKey: string
  otherLabel: string
  otherNip: string | null
  kinds: MatchKind[]
  strength: Strength
  invoiceIds: string[]
  total: number
  lastDate: string | null
}

export interface InvoiceOverlapInput {
  people: HrPerson[]
  invoices: PurchaseInvoiceLite[]
  /** Przelewy wychodzące z wyciągów firmy */
  outgoing?: OutgoingTx[]
  /** Faktura → rachunki, na które ją zapłacono (z wyciągu) */
  invoiceAccounts?: Map<string, string[]>
  /** Faktura → rachunki z treści faktury (XML KSeF) */
  invoiceXmlAccounts?: Map<string, string[]>
  /** Faktury, w których treści (XML) jest PESEL / numer osoby: personKey → invoice ids */
  peselInXml?: Map<string, Set<string>>
  /** Typy umów, przy których faktury są oczekiwane (np. B2B) – pomijane */
  skipContractTypes?: string[]
}

export const pKey = (p: Pick<HrPerson, 'kind' | 'id'>) => `${p.kind}:${p.id}`

/**
 * Rachunki wspólne: ten sam numer konta na wyciągu pod nazwiskami różnych osób (np. jedna osoba odbiera
 * wypłaty za kilku pracowników, konto pośrednika). Takiego konta nie przypisujemy nikomu.
 */
export function sharedAccounts(outgoing: OutgoingTx[] = []): Set<string> {
  const names = new Map<string, string[]>()
  for (const t of outgoing) {
    const acc = cleanAccount(t.counterparty_account)
    const name = normText(t.counterparty_name)
    if (!acc || !name) continue
    const list = names.get(acc) ?? []
    if (!list.includes(name)) list.push(name)
    names.set(acc, list)
  }
  const out = new Set<string>()
  for (const [acc, list] of names) {
    if (list.length < 2) continue
    // Różne zapisy tej samej osoby („ANDRII KOWALCZUK” i „ANDRII KOWALCZUK UL. …”) to nie konto wspólne
    const keys = list.map(n => nameTokens(n))
    const same = keys.every(
      k => keys[0].slice(0, 2).every(t => k.includes(t)) || k.slice(0, 2).every(t => keys[0].includes(t)),
    )
    if (!same) out.add(acc)
  }
  return out
}

/** „Повернення / відшкодування / компенсація витрат” (po normText, czyli łacinką), rosyjskie „возврат” i polskie „zwrot”. */
const REIMBURSEMENT = new RegExp(
  `\\b(zwrot|${['повернен', 'відшкод', 'возврат', 'возмещ', 'компенсація витрат'].map(normText).join('|')})`,
)

/** Przelew „ZWROT ZA …” = zwrot pracownikowi za zakupy zapłacone z własnych pieniędzy, nie zapłata za jego usługę. */
export const isReimbursementText = (s: string | null | undefined) => REIMBURSEMENT.test(normText(s))
export const isReimbursement = (t: Pick<OutgoingTx, 'title'>) => isReimbursementText(t.title)

/** Rachunki, na które firma przelewała pieniądze tej osobie (wg nazwy odbiorcy na wyciągu) + rachunek z kartoteki. */
export function personAccounts(
  p: HrPerson,
  outgoing: OutgoingTx[] = [],
  shared: Set<string> = sharedAccounts(outgoing),
): Set<string> {
  const out = new Set<string>()
  const own = cleanAccount(p.bank_account)
  if (own) out.add(own)
  for (const t of outgoing) {
    const acc = cleanAccount(t.counterparty_account)
    if (acc && !shared.has(acc) && nameMatches(t.counterparty_name, p.first_name, p.last_name)) out.add(acc)
  }
  return out
}

/**
 * Sprzedawca to spółka / firma z osobowością prawną (sp. z o.o., S.A., spółka jawna, GmbH, ТОВ …), a nie osoba.
 * Taka faktura nie jest „od osoby z Kadr”, nawet gdy pracownik ją zapłacił z własnych pieniędzy
 * i dostał zwrot na swoje konto albo jego PESEL jest w treści (np. badania, szkolenie).
 */
export function isCompanySeller(sellerName: string | null | undefined): boolean {
  const n = ` ${normText(sellerName)} `
  // Spółka cywilna to wspólnicy – osoby fizyczne
  if (/ (spolka cywilna|s c) /.test(n)) return false
  return / (sp z o o|sp zoo|spolka|sp k|sp j|sp p|s a|sa|s k a|ska|gmbh|ag|ltd|llc|inc|plc|s r o|sro|a s|kft|bv|tov) /.test(
    n,
  )
}

/**
 * Dopasowanie osób z Kadr do sprzedawców z faktur kosztowych.
 * NIP / PESEL / numer rachunku = „pewne”, samo imię i nazwisko = „prawdopodobne”.
 * Przy spółce jako sprzedawcy liczy się tylko NIP: zwrot pracownikowi za zakupy (paliwo, materiały) i PESEL
 * w treści faktury (badania, szkolenia) to nie faktura od tej osoby.
 * Wynik: jedna para osoba ↔ sprzedawca (klucz NIP, a bez NIP – znormalizowana nazwa) z listą faktur.
 */
export function detectInvoiceOverlaps(input: InvoiceOverlapInput): InvoiceOverlap[] {
  const skip = new Set(input.skipContractTypes ?? ['b2b'])
  const people = input.people.filter(p => !skip.has(p.contract_type ?? ''))
  const pairs = new Map<string, InvoiceOverlap>()
  const shared = sharedAccounts(input.outgoing)
  const accountsBy = new Map(people.map(p => [pKey(p), personAccounts(p, input.outgoing, shared)]))

  for (const inv of input.invoices) {
    const sellerNip = cleanId(inv.seller_nip)
    const otherKey = sellerNip.length >= 8 ? `nip:${sellerNip}` : `name:${normText(inv.seller_name)}`
    if (otherKey === 'name:') continue
    const company = isCompanySeller(inv.seller_name)
    const paidTo = company
      ? []
      : [...(input.invoiceAccounts?.get(inv.id) ?? []), ...(input.invoiceXmlAccounts?.get(inv.id) ?? [])]
          .map(cleanAccount)
          .filter(Boolean)
    for (const p of people) {
      const kinds: MatchKind[] = []
      const nip = cleanId(p.nip)
      const pesel = cleanId(p.pesel)
      if (nip.length >= 8 && nip === sellerNip) kinds.push('nip')
      if (pesel.length >= 8 && (pesel === sellerNip || input.peselInXml?.get(pKey(p))?.has(inv.id))) kinds.push('pesel')
      const accs = accountsBy.get(pKey(p))!
      if (accs.size && paidTo.some(a => accs.has(a))) kinds.push('account')
      if (nameMatches(inv.seller_name, p.first_name, p.last_name)) kinds.push('name')
      if (!kinds.length) continue
      const key = `${pKey(p)}|${otherKey}`
      let pair = pairs.get(key)
      if (!pair) {
        pair = {
          person: p,
          otherKey,
          otherLabel: (inv.seller_name ?? '').trim() || sellerNip,
          otherNip: sellerNip || null,
          kinds: [],
          strength: 'likely',
          invoiceIds: [],
          total: 0,
          lastDate: null,
        }
        pairs.set(key, pair)
      }
      for (const k of kinds) if (!pair.kinds.includes(k)) pair.kinds.push(k)
      pair.invoiceIds.push(inv.id)
      pair.total = Math.round((pair.total + (Number(inv.gross_amount) || 0)) * 100) / 100
      if (inv.issue_date && (!pair.lastDate || inv.issue_date > pair.lastDate)) pair.lastDate = inv.issue_date
    }
  }
  for (const pair of pairs.values()) {
    pair.kinds.sort((a, b) => KIND_ORDER.indexOf(a) - KIND_ORDER.indexOf(b))
    pair.strength = pair.kinds.some(k => k !== 'name') ? 'sure' : 'likely'
  }
  return [...pairs.values()]
}

const KIND_ORDER: MatchKind[] = ['nip', 'pesel', 'account', 'name']

export interface DuplicatePair {
  a: HrPerson
  b: HrPerson
  kinds: MatchKind[]
  strength: Strength
}

/**
 * Ta sama osoba dwa razy w Kadrach: w tej samej kartotece (dwie aktywne karty) albo
 * podwykonawca B2B (wystawia faktury), który ma też drugą kartę z umową.
 * Karta zatrudnionego na umowę o pracę w liście obecności i w „Pracownikach” to normalne – pomijamy.
 */
export function detectDuplicates(people: HrPerson[]): DuplicatePair[] {
  const live = people.filter(p => p.active !== false && !p.archived)
  const out: DuplicatePair[] = []
  for (let i = 0; i < live.length; i++) {
    for (let j = i + 1; j < live.length; j++) {
      const a = live[i]
      const b = live[j]
      const sameTable = a.kind === b.kind
      const b2b = a.contract_type === 'b2b' || b.contract_type === 'b2b'
      if (!sameTable && !b2b) continue
      const kinds: MatchKind[] = []
      const pa = cleanId(a.pesel)
      const pb = cleanId(b.pesel)
      if (pa.length >= 8 && pa === pb) kinds.push('pesel')
      const na = cleanId(a.nip)
      if (na.length >= 8 && na === cleanId(b.nip)) kinds.push('nip')
      const aa = cleanAccount(a.bank_account)
      if (aa && aa === cleanAccount(b.bank_account)) kinds.push('account')
      const ka = personNameKey(a.first_name, a.last_name)
      if (ka && ka === personNameKey(b.first_name, b.last_name)) kinds.push('name')
      // Różne PESEL-e przy tym samym imieniu i nazwisku = dwie różne osoby
      if (kinds.length === 1 && kinds[0] === 'name' && pa.length >= 8 && pb.length >= 8 && pa !== pb) continue
      if (!kinds.length) continue
      out.push({ a, b, kinds, strength: kinds.some(k => k !== 'name') ? 'sure' : 'likely' })
    }
  }
  return out
}

/** Klucz pary duplikatów niezależny od kolejności. */
export function duplicateKeys(d: DuplicatePair): { person: HrPerson; otherKey: string; other: HrPerson } {
  const [x, y] = pKey(d.a) < pKey(d.b) ? [d.a, d.b] : [d.b, d.a]
  return { person: x, other: y, otherKey: pKey(y) }
}

export interface MonthAmounts {
  period: string
  hr: number
  invoices: number
}

/** Zestawienie miesięczne: wypłaty z Kadr i faktury tej osoby, miesiące z obiema kwotami na górze listy decyzji. */
export function mergeMonths(
  hr: { period: string; amount: number }[],
  inv: { period: string; amount: number }[],
): MonthAmounts[] {
  const m = new Map<string, MonthAmounts>()
  const get = (p: string) => m.get(p) ?? (m.set(p, { period: p, hr: 0, invoices: 0 }), m.get(p)!)
  for (const r of hr) if (r.period) get(r.period).hr = Math.round((get(r.period).hr + r.amount) * 100) / 100
  for (const r of inv)
    if (r.period) get(r.period).invoices = Math.round((get(r.period).invoices + r.amount) * 100) / 100
  return [...m.values()].sort((a, b) => b.period.localeCompare(a.period))
}
