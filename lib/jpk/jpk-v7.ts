import { round2, roundWhole } from '@/lib/utils'
import type { VatRegister, VatRow } from './vat-register'
import { xmlEscape } from '@/lib/xml-text'

/**
 * Plik JPK_V7M(3) / JPK_V7K(3) (ewidencja + deklaracja VAT-7(23) / VAT-7K(17)),
 * schematy z 19.12.2025 (obowiązują od okresów 2026 r.). Kolejność elementów zgodna z XSD.
 */

export const JPK_NS = { M: 'http://crd.gov.pl/wzor/2025/12/19/14090/', K: 'http://crd.gov.pl/wzor/2025/12/19/14089/' }
const ETD = 'http://crd.gov.pl/xml/schematy/dziedzinowe/mf/2022/09/13/eD/DefinicjeTypy/'

export interface JpkSubject {
  nip: string
  kind: 'company' | 'person'
  fullName: string
  firstName?: string | null
  lastName?: string | null
  birthDate?: string | null
  email: string
  phone?: string | null
  taxOffice: string
}

export interface JpkOptions {
  variant: 'M' | 'K'
  year: number
  month: number
  /** 1 = złożenie, 2 = korekta */
  purpose: 1 | 2
  /** Ewidencja za ten miesiąc */
  register: VatRegister
  /** Rejestry, z których liczymy deklarację (M: ten sam miesiąc; K: trzy miesiące kwartału). Brak = plik bez deklaracji. */
  declarationRegisters?: VatRegister[]
  /** P_39: nadwyżka z poprzedniej deklaracji */
  carryOver?: number
  /** P_54: zwrot nadwyżki na rachunek zamiast przeniesienia */
  refund?: boolean
  createdAt?: string
}

export interface Declaration {
  fields: Record<string, number>
  toPay: number
  excess: number
}

const esc = xmlEscape
const el = (name: string, v: unknown) =>
  v === null || v === undefined || v === '' ? '' : `<${name}>${esc(v)}</${name}>`
const amt = (v: number) => round2(v).toFixed(2)
const whole = (v: number) => roundWhole(v)

/** Deklaracja (część P_10…P_69) z sum ewidencji. Kwoty w pełnych złotych. */
export function computeDeclaration(registers: VatRegister[], carryOver = 0, refund = false): Declaration {
  const s: Record<string, number> = {}
  const p: Record<string, number> = {}
  for (const r of registers) {
    for (const [k, v] of Object.entries(r.salesTotals)) s[k] = (s[k] ?? 0) + v
    for (const [k, v] of Object.entries(r.purchaseTotals)) p[k] = (p[k] ?? 0) + v
  }
  const f: Record<string, number> = {}
  // P_10..P_36 = sumy K_10..K_36 (zaokrąglone do zł)
  for (let i = 10; i <= 36; i++) {
    const v = whole(s[`K_${i}`] ?? 0)
    if (v) f[`P_${i}`] = v
  }
  if (s.K_360) f.P_360 = whole(s.K_360)
  const sumKeys = (keys: number[]) => keys.reduce((t, i) => t + (f[`P_${i}`] ?? 0), 0)
  f.P_37 = sumKeys([10, 11, 13, 15, 17, 19, 21, 22, 23, 25, 27, 29, 31])
  f.P_38 = sumKeys([16, 18, 20, 24, 26, 28, 30, 32, 33, 34]) - sumKeys([35, 36]) - (f.P_360 ?? 0)
  if (carryOver) f.P_39 = whole(carryOver)
  for (const [pk, kk] of [
    ['P_40', 'K_40'],
    ['P_41', 'K_41'],
    ['P_42', 'K_42'],
    ['P_43', 'K_43'],
    ['P_44', 'K_44'],
    ['P_45', 'K_45'],
    ['P_46', 'K_46'],
    ['P_47', 'K_47'],
  ]) {
    const v = whole(p[kk] ?? 0)
    if (v) f[pk] = v
  }
  f.P_48 = (f.P_39 ?? 0) + (f.P_41 ?? 0) + (f.P_43 ?? 0) + (f.P_44 ?? 0) + (f.P_45 ?? 0) + (f.P_46 ?? 0) + (f.P_47 ?? 0)
  const toPay = Math.max(f.P_38 - f.P_48, 0)
  const excess = Math.max(f.P_48 - f.P_38, 0)
  f.P_51 = toPay
  if (excess) {
    f.P_53 = excess
    if (refund) f.P_54 = excess
    else f.P_62 = excess
  }
  // P_68 / P_69: ile w P_15…P_20 jest zmniejszeń z ulgi na złe długi (art. 89a ust. 1); zwiększeń po zapłacie nie ma tu
  const relief = registers.flatMap(r => r.sales ?? []).filter(r => r.badDebt?.stage === 'relief')
  if (relief.length) {
    const total = (keys: string[]) =>
      whole(relief.reduce((t, r) => t + keys.reduce((s2, k) => s2 + (r.k[k] ?? 0), 0), 0))
    f.P_68 = total(['K_15', 'K_17', 'K_19'])
    f.P_69 = total(['K_16', 'K_18', 'K_20'])
  }
  return { fields: f, toPay, excess }
}

function subject(s: JpkSubject): string {
  if (s.kind === 'person') {
    return (
      '<OsobaFizyczna>' +
      `<etd:NIP>${esc(s.nip)}</etd:NIP><etd:ImiePierwsze>${esc(s.firstName)}</etd:ImiePierwsze>` +
      `<etd:Nazwisko>${esc(s.lastName)}</etd:Nazwisko><etd:DataUrodzenia>${esc(s.birthDate)}</etd:DataUrodzenia>` +
      el('Email', s.email) +
      el('Telefon', s.phone?.replace(/[^\d+]/g, '').slice(0, 16)) +
      '</OsobaFizyczna>'
    )
  }
  return (
    '<OsobaNiefizyczna>' +
    el('NIP', s.nip) +
    el('PelnaNazwa', s.fullName.slice(0, 240)) +
    el('Email', s.email) +
    el('Telefon', s.phone?.replace(/[^\d+]/g, '').slice(0, 16)) +
    '</OsobaNiefizyczna>'
  )
}

/** Kolejność pól części deklaracyjnej wg XSD: [pierwsze, drugie, czy drugie wymagane w parze]. */
const DECL_ORDER: (string | [string, string, boolean])[] = [
  'P_10',
  ['P_11', 'P_12', false],
  ['P_13', 'P_14', false],
  ['P_15', 'P_16', true],
  ['P_17', 'P_18', true],
  ['P_19', 'P_20', true],
  'P_21',
  'P_22',
  ['P_23', 'P_24', true],
  ['P_25', 'P_26', true],
  ['P_27', 'P_28', true],
  ['P_29', 'P_30', true],
  ['P_31', 'P_32', true],
  'P_33',
  'P_34',
  'P_35',
  'P_36',
]

function declarationXml(d: Declaration, variant: 'M' | 'K', quarter: number): string {
  const f = d.fields
  let pos = ''
  for (const x of DECL_ORDER) {
    if (typeof x === 'string') {
      if (f[x]) pos += el(x, f[x])
      continue
    }
    const [a, b, both] = x
    if (!f[a] && !f[b]) continue
    pos += el(a, f[a] ?? 0) + (both || f[b] ? el(b, f[b] ?? 0) : '')
  }
  if (f.P_360) pos += el('P_360', f.P_360)
  pos += el('P_37', f.P_37) + el('P_38', f.P_38)
  if (f.P_39) pos += el('P_39', f.P_39)
  if (f.P_40 || f.P_41) pos += el('P_40', f.P_40 ?? 0) + el('P_41', f.P_41 ?? 0)
  if (f.P_42 || f.P_43) pos += el('P_42', f.P_42 ?? 0) + el('P_43', f.P_43 ?? 0)
  for (const k of ['P_44', 'P_45', 'P_46', 'P_47']) if (f[k]) pos += el(k, f[k])
  pos += el('P_48', f.P_48)
  pos += el('P_51', f.P_51)
  if (f.P_53) pos += el('P_53', f.P_53)
  if (f.P_54) pos += el('P_54', f.P_54) + el('P_55', 1)
  if (f.P_62) pos += el('P_62', f.P_62)
  if (f.P_68 !== undefined) pos += el('P_68', f.P_68) + el('P_69', f.P_69)
  const kod =
    variant === 'M'
      ? '<KodFormularzaDekl kodSystemowy="VAT-7 (23)" kodPodatku="VAT" rodzajZobowiazania="Z" wersjaSchemy="1-0E">VAT-7</KodFormularzaDekl><WariantFormularzaDekl>23</WariantFormularzaDekl>'
      : `<KodFormularzaDekl kodSystemowy="VAT-7K (17)" kodPodatku="VAT" rodzajZobowiazania="Z" wersjaSchemy="1-0E">VAT-7K</KodFormularzaDekl><WariantFormularzaDekl>17</WariantFormularzaDekl><Kwartal>${quarter}</Kwartal>`
  return `<Deklaracja><Naglowek>${kod}</Naglowek><PozycjeSzczegolowe>${pos}</PozycjeSzczegolowe><Pouczenia>1</Pouczenia></Deklaracja>`
}

const KSEF_RE =
  /^([1-9]((\d[1-9])|([1-9]\d))\d{7}|M\d{9}|[A-Z]{3}\d{7})-(20[2-9][0-9]|2[1-9][0-9]{2}|[3-9][0-9]{3})(0[1-9]|1[0-2])(0[1-9]|[1-2][0-9]|3[0-1])-([0-9A-F]{6})-?([0-9A-F]{6})-([0-9A-F]{2})$/

function mark(r: VatRow): string {
  if (r.mark === 'KSEF' && r.ksef_number && KSEF_RE.test(r.ksef_number)) return el('NrKSeF', r.ksef_number)
  if (r.mark === 'OFF') return el('OFF', 1)
  if (r.mark === 'DI') return el('DI', 1)
  return el('BFK', 1)
}

const kFields = (r: VatRow, list: (string | [string, string])[]) =>
  list
    .map(x => {
      if (Array.isArray(x)) {
        const [a, b] = x
        return r.k[a] || r.k[b] ? el(a, amt(r.k[a] ?? 0)) + el(b, amt(r.k[b] ?? 0)) : ''
      }
      return r.k[x] ? el(x, amt(r.k[x])) : ''
    })
    .join('')

const SALE_K: (string | [string, string])[] = [
  'K_10',
  'K_11',
  'K_12',
  'K_13',
  'K_14',
  ['K_15', 'K_16'],
  ['K_17', 'K_18'],
  ['K_19', 'K_20'],
  'K_21',
  'K_22',
  ['K_23', 'K_24'],
  ['K_25', 'K_26'],
  ['K_27', 'K_28'],
  ['K_29', 'K_30'],
  ['K_31', 'K_32'],
  'K_33',
  'K_34',
  'K_35',
  'K_36',
  'K_360',
]
const PURCHASE_K: (string | [string, string])[] = [['K_40', 'K_41'], ['K_42', 'K_43'], 'K_44', 'K_45', 'K_46', 'K_47']

export function buildJpkV7Xml(
  subjectData: JpkSubject,
  o: JpkOptions,
): { xml: string; declaration: Declaration | null } {
  const created = (o.createdAt ?? new Date().toISOString()).replace(/\.\d{3}Z$/, 'Z')
  const quarter = Math.ceil(o.month / 3)
  const declaration = o.declarationRegisters ? computeDeclaration(o.declarationRegisters, o.carryOver, o.refund) : null
  const reg = o.register

  const sales = reg.sales
    .map(
      r =>
        '<SprzedazWiersz>' +
        el('LpSprzedazy', r.lp) +
        (r.country ? el('KodKrajuNadaniaTIN', r.country) : '') +
        el('NrKontrahenta', r.counterparty_id.slice(0, 50) || 'BRAK') +
        el('NazwaKontrahenta', r.counterparty_name.slice(0, 240) || 'BRAK') +
        el('DowodSprzedazy', r.doc_number.slice(0, 256) || 'BRAK') +
        el('DataWystawienia', r.issue_date) +
        el('DataSprzedazy', r.other_date) +
        mark(r) +
        el('TypDokumentu', r.doc_type) +
        r.gtu.map(g => el(g, 1)).join('') +
        (r.badDebt
          ? el('KorektaPodstawyOpodt', 1) +
            el(r.badDebt.stage === 'relief' ? 'TerminPlatnosci' : 'DataZaplaty', r.badDebt.date)
          : '') +
        kFields(r, SALE_K) +
        (r.margin ? el('SprzedazVAT_Marza', amt(r.margin)) : '') +
        '</SprzedazWiersz>',
    )
    .join('')
  const purchases = reg.purchases
    .map(
      r =>
        '<ZakupWiersz>' +
        el('LpZakupu', r.lp) +
        (r.country ? el('KodKrajuNadaniaTIN', r.country) : '') +
        el('NrDostawcy', r.counterparty_id.slice(0, 50) || 'BRAK') +
        el('NazwaDostawcy', r.counterparty_name.slice(0, 240) || 'BRAK') +
        el('DowodZakupu', r.doc_number.slice(0, 256) || 'BRAK') +
        el('DataZakupu', r.issue_date) +
        el('DataWplywu', r.other_date && r.other_date !== r.issue_date ? r.other_date : null) +
        mark(r) +
        el('DokumentZakupu', r.doc_type) +
        kFields(r, PURCHASE_K) +
        '</ZakupWiersz>',
    )
    .join('')

  const taxDue = reg.taxDue
  const taxDed = reg.taxDeductible
  const xml =
    '<?xml version="1.0" encoding="UTF-8"?>' +
    `<JPK xmlns="${JPK_NS[o.variant]}" xmlns:etd="${ETD}">` +
    '<Naglowek>' +
    `<KodFormularza kodSystemowy="JPK_V7${o.variant} (3)" wersjaSchemy="1-0E">JPK_VAT</KodFormularza>` +
    '<WariantFormularza>3</WariantFormularza>' +
    el('DataWytworzeniaJPK', created) +
    el('NazwaSystemu', 'SuperKsiegowa') +
    `<CelZlozenia poz="P_7">${o.purpose}</CelZlozenia>` +
    el('KodUrzedu', subjectData.taxOffice) +
    el('Rok', o.year) +
    el('Miesiac', o.month) +
    '</Naglowek>' +
    `<Podmiot1 rola="Podatnik">${subject(subjectData)}</Podmiot1>` +
    (declaration ? declarationXml(declaration, o.variant, quarter) : '') +
    '<Ewidencja>' +
    sales +
    `<SprzedazCtrl>${el('LiczbaWierszySprzedazy', reg.sales.length)}${el('PodatekNalezny', amt(taxDue))}</SprzedazCtrl>` +
    purchases +
    `<ZakupCtrl>${el('LiczbaWierszyZakupow', reg.purchases.length)}${el('PodatekNaliczony', amt(taxDed))}</ZakupCtrl>` +
    '</Ewidencja>' +
    '</JPK>'
  return { xml, declaration }
}

/** Kontrole przed wygenerowaniem pliku. */
export function checkJpkSubject(s: Partial<JpkSubject>, year: number): string[] {
  const e: string[] = []
  if (!/^\d{10}$/.test(s.nip ?? '')) e.push('Brak poprawnego NIP firmy')
  if (!/^\d{4}$/.test(s.taxOffice ?? '')) e.push('Wybierz urząd skarbowy w ustawieniach JPK')
  if (!s.email || !/.+@.+/.test(s.email)) e.push('Podaj e-mail kontaktowy do JPK')
  if (s.kind === 'person' && (!s.firstName || !s.lastName || !s.birthDate))
    e.push('Dla osoby fizycznej podaj imię, nazwisko i datę urodzenia')
  if (s.kind !== 'person' && !s.fullName) e.push('Brak pełnej nazwy firmy')
  if (year < 2026)
    e.push('JPK_V7 (3) obsługuje okresy od stycznia 2026; za wcześniejsze okresy użyj programu księgowego')
  return e
}
