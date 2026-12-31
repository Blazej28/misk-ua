/**
 * JPK_KR_PD(1): księgi rachunkowe przekazywane razem z CIT-8 (podatnicy CIT, za lata od 2025 r.).
 * Schemat: http://jpk.mf.gov.pl/wzor/2024/09/04/09041/ (kodSystemowy „JPK_KR_PD (1)”, wersjaSchemy 1-1).
 *
 * Plik ma: Naglowek, Podmiot1 (NIP, nazwa, adres), Kontrahent (słownik kontrahentów),
 * ZOiS7 (zestawienie obrotów i sald jednostek pozostałych ze znacznikami kont S_12_1…S_12_3),
 * Dziennik z KontoZapis (zapisy Wn/Ma), Ctrl (sumy kontrolne) i RPD (rozliczenie podatku dochodowego K_1…K_8).
 *
 * Funkcje są czyste (bez bazy), dane dostarcza trasa /api/ksiegowosc/jpk-kr-pd.
 */

import { synthetic } from './chart'
import { JPK_PD_MARKERS, JPK_POZ_MARKERS } from './jpk-kr-markers'
import { round2 } from '@/lib/utils'
import { xmlEscape } from '@/lib/xml-text'

export const JPK_KR_PD_NS = 'http://jpk.mf.gov.pl/wzor/2024/09/04/09041/'
export const JPK_KR_PD_ETD = 'http://crd.gov.pl/xml/schematy/dziedzinowe/mf/2022/01/05/eD/DefinicjeTypy/'

export interface JpkKrAccount {
  number: string
  name: string
  type: string
  bs_position?: string | null
  bs_position_credit?: string | null
  pl_position?: string | null
  tax_flag?: string | null
  /** znaczniki ustawione ręcznie (nadpisują domyślne) */
  jpk_marker?: string | null
  jpk_marker2?: string | null
  jpk_pd?: string | null
}

export interface JpkKrLine {
  account_number: string
  side: 'Wn' | 'Ma'
  amount: number
  description?: string | null
  counterparty_nip?: string | null
  counterparty_name?: string | null
}

export interface JpkKrEntry {
  entry_no: number | null
  journal: string
  doc_number: string
  doc_date: string
  operation_date?: string | null
  booking_date: string
  description: string
  counterparty_nip?: string | null
  counterparty_name?: string | null
  posted_by_name?: string | null
  ksef_number?: string | null
  lines: JpkKrLine[]
}

export interface JpkKrSettings {
  tax_office_code: string
  voivodeship: string
  county: string
  commune: string
  street?: string | null
  house_no: string
  flat_no?: string | null
  city: string
  postal_code: string
}

export interface JpkKrSubject {
  nip: string
  name: string
  regon?: string | null
  estonian?: boolean
}

export interface JpkKrAdjustment {
  kind: 'nkup' | 'npnp' | 'kup' | 'przychod' | 'darowizna'
  amount: number
}

export interface JpkKrInput {
  subject: JpkKrSubject
  settings: JpkKrSettings
  year: number
  /** rok obrotowy (domyślnie kalendarzowy) */
  fiscalFrom?: string
  fiscalTo?: string
  purpose?: 1 | 2
  accounts: JpkKrAccount[]
  entries: JpkKrEntry[]
  adjustments?: JpkKrAdjustment[]
  /** do testów: stała data wytworzenia */
  now?: Date
}

export const esc = xmlEscape
export const tok = (v: unknown, n = 256) => {
  const s = String(v ?? '')
    .replace(/\s+/g, ' ')
    .trim()
  return s.length > n ? s.slice(0, n) : s
}
const amt = (n: number) => round2(n).toFixed(2)
export const el = (name: string, v: unknown) =>
  v === null || v === undefined || v === '' ? '' : `<${name}>${esc(v)}</${name}>`

/** Domyślne znaczniki dla kont wzorcowego planu kont (S_12_1 i dla kont dwustronnych S_12_2). */
export const DEFAULT_POZ_BY_ACCOUNT: Record<string, [string, string?]> = {
  '010': ['BAAII1e_W'],
  '020': ['BAAI3_W'],
  '071': ['BAAII1e_U'],
  '072': ['BAAI3_U'],
  '080': ['BAAII2_W'],
  '100': ['BABIII1c1_SPKR'],
  '130': ['BABIII1c1_SPKR'],
  '139': ['BABIII1c1_SPKR'],
  '201': ['BABII3a_D12', 'BPBIII3e'],
  '202': ['BPBIII3d_D12', 'BABI5'],
  '221': ['BABII3b'],
  '222': ['BPBIII3g'],
  '223': ['BPBIII3g', 'BABII3b'],
  '225': ['BPBIII3g', 'BABII3b'],
  '226': ['BPBIII3g', 'BABII3b'],
  '229': ['BPBIII3g', 'BABII3b'],
  '231': ['BPBIII3h', 'BABII3c_W'],
  '234': ['BABII3c_W', 'BPBIII3i'],
  '240': ['BABII3c_W', 'BPBIII3i'],
  '249': ['BABII3c_W', 'BPBIII3i'],
  '300': ['BABI1', 'BPBIII3i'],
  '310': ['BABI1'],
  '330': ['BABI4'],
  '400': ['RPBI'],
  '401': ['RPBII'],
  '402': ['RPBIII'],
  '403': ['RPBIV_POZ'],
  '404': ['RPBV'],
  '405': ['RPBVI'],
  '409': ['RPBVII'],
  '640': ['BABIV'],
  '700': ['RPAI_RKAI_POZ'],
  '730': ['RPAIV_RKAII_POZ'],
  '731': ['RPBVIII_RKBII_POZ'],
  '750': ['RPGV_RKJV_POZ'],
  '751': ['RPHIV_RKKIV_POZ'],
  '760': ['RPDIV_RKGIV_P'],
  '761': ['RPEIII_RKHIII_P'],
  '800': ['BPAI'],
  '810': ['BPAII_INN'],
  '820': ['BPAV'],
  '840': ['BPBIV2_K'],
  '860': ['BPAVI'],
  '870': ['RPJ_RKM_B'],
  // konta wyceny bilansowej walut (lib/gl/fx-valuation.ts): różnice kursowe, nie „pozostałe”
  '750-WYC': ['RPGV_RKJV_RK'],
  '751-WYC': ['RPHIV_RKKIV_RK'],
  // zrealizowane różnice kursowe (lib/gl/fx-accounts.ts)
  '750-RK': ['RPGV_RKJV_RK'],
  '751-RK': ['RPHIV_RKKIV_RK'],
}

/** Domyślny znacznik PD dla kont dodawanych przez program (pierwszeństwo przed NKUP/NPNP konta). */
const DEFAULT_PD_BY_ACCOUNT: Record<string, string> = {
  // niezrealizowane różnice kursowe z wyceny to różnice przejściowe: przychód / koszt podatkowy w roku zapłaty
  '750-WYC': 'PD2',
  '751-WYC': 'PD5',
}

/** Znacznik z pozycji bilansu / RZiS, gdy konto nie jest z wzorcowego planu. */
const BY_BS: Record<string, string> = {
  'AA.I': 'BAAI3_W',
  'AA.II': 'BAAII1e_W',
  'AA.III': 'BAAIII3_W',
  'AA.IV': 'BAAIV4_W',
  'AB.I': 'BABI4',
  'AB.II': 'BABII3c_W',
  'AB.III': 'BABIII1c1_SPKR',
  'AB.IV': 'BABIV',
  'PA.I': 'BPAI',
  'PA.II': 'BPAII_INN',
  'PA.VI': 'BPAV',
  'PA.VII': 'BPAVI',
  'PB.I': 'BPBI3_K',
  'PB.II': 'BPBII3e',
  'PB.III': 'BPBIII3i',
  'PB.IV': 'BPBIV2_K',
}
const BY_PL: Record<string, string> = {
  'A.I': 'RPAI_RKAI_POZ',
  'A.IV': 'RPAIV_RKAII_POZ',
  'B.I': 'RPBI',
  'B.II': 'RPBII',
  'B.III': 'RPBIII',
  'B.IV': 'RPBIV_POZ',
  'B.V': 'RPBV',
  'B.VI': 'RPBVI',
  'B.VII': 'RPBVII',
  'B.VIII': 'RPBVIII_RKBII_POZ',
  D: 'RPDIV_RKGIV_P',
  E: 'RPEIII_RKHIII_P',
  G: 'RPGV_RKJV_POZ',
  H: 'RPHIV_RKKIV_POZ',
  L: 'RPJ_RKM_B',
}

export interface AccountMarkers {
  poz: string
  poz2: string | null
  pd: string | null
  /** true, gdy znacznik ustawiono ręcznie */
  manual: boolean
}

/** Znaczniki konta: ręczne → konto z wzorcowego planu (także analityka) → pozycja sprawozdania → INNE. */
export function accountMarkers(a: JpkKrAccount, parent?: JpkKrAccount): AccountMarkers {
  const valid = (m?: string | null) => (m && JPK_POZ_MARKERS[m] ? m : null)
  const validPd = (m?: string | null) => (m && JPK_PD_MARKERS[m] ? m : null)
  const manualPoz = valid(a.jpk_marker) ?? valid(parent?.jpk_marker)
  const def = DEFAULT_POZ_BY_ACCOUNT[a.number] ?? DEFAULT_POZ_BY_ACCOUNT[synthetic(a.number)]
  const bs = a.bs_position ?? parent?.bs_position
  const bsC = a.bs_position_credit ?? parent?.bs_position_credit
  const pl = a.pl_position ?? parent?.pl_position
  const fromPos = (pl && BY_PL[pl]) || (bs && BY_BS[bs]) || null
  const poz = manualPoz ?? def?.[0] ?? fromPos ?? 'INNE'
  let poz2 =
    valid(a.jpk_marker2) ??
    valid(parent?.jpk_marker2) ??
    (manualPoz ? null : def ? (def[1] ?? null) : bsC && bsC !== bs ? (BY_BS[bsC] ?? null) : null)
  if (poz2 === poz) poz2 = null
  const flag = a.tax_flag ?? parent?.tax_flag
  const pd =
    validPd(a.jpk_pd) ??
    validPd(parent?.jpk_pd) ??
    DEFAULT_PD_BY_ACCOUNT[a.number] ??
    (flag === 'nkup' ? 'PD4' : flag === 'npnp' ? 'PD2' : null)
  return { poz, poz2, pd, manual: !!(manualPoz || a.jpk_marker2 || a.jpk_pd) }
}

const JOURNAL_NAMES: Record<string, [string, string]> = {
  BO: ['Bilans otwarcia', 'BO'],
  SPR: ['Sprzedaż', 'Faktura sprzedaży'],
  ZAK: ['Zakup', 'Faktura zakupu'],
  BANK: ['Bank', 'Wyciąg bankowy'],
  KAS: ['Kasa', 'Raport kasowy'],
  PLA: ['Płace', 'Lista płac'],
  AM: ['Amortyzacja', 'Plan amortyzacji'],
  PK: ['Polecenie księgowania', 'PK'],
  ZAM: ['Zamknięcie roku', 'PK'],
}

const KSEF_RE =
  /^([1-9]((\d[1-9])|([1-9]\d))\d{7}|M\d{9}|[A-Z]{3}\d{7})-(20[2-9][0-9]|2[1-9][0-9]{2}|[3-9][0-9]{3})(0[1-9]|1[0-2])(0[1-9]|[1-2][0-9]|3[0-1])-([0-9A-F]{6})-?([0-9A-F]{6})-([0-9A-F]{2})$/
const NIP_RE = /^[1-9]((\d[1-9])|([1-9]\d))\d{7}$/
export const cleanNip = (v?: string | null) =>
  String(v ?? '')
    .replace(/[\s-]/g, '')
    .replace(/^PL/i, '')

/** Kod kontrahenta: NIP albo skrót nazwy. */
function partyCode(nip?: string | null, name?: string | null): string | null {
  const n = cleanNip(nip)
  if (n) return n
  const s = tok(name, 60)
  return s || null
}

export interface JpkKrResult {
  xml: string
  entries: number
  lines: number
  debit: number
  credit: number
  accounts: number
  warnings: string[]
  rpd: number[]
}

/** Braki w ustawieniach, które blokują wygenerowanie pliku. */
export function missingSettings(s: Partial<JpkKrSettings>, subject: Partial<JpkKrSubject>): string[] {
  const out: string[] = []
  if (!NIP_RE.test(cleanNip(subject.nip))) out.push('NIP firmy')
  if (!tok(subject.name)) out.push('nazwa firmy')
  if (!/^\d{4}$/.test(s.tax_office_code ?? '')) out.push('kod urzędu skarbowego (4 cyfry)')
  if (!tok(s.voivodeship)) out.push('województwo')
  if (!tok(s.county)) out.push('powiat')
  if (!tok(s.commune)) out.push('gmina')
  if (!tok(s.house_no)) out.push('numer domu')
  if (!tok(s.city)) out.push('miejscowość')
  if (!tok(s.postal_code)) out.push('kod pocztowy')
  return out
}

export function buildJpkKrPd(input: JpkKrInput): JpkKrResult {
  const { subject, settings: s, year } = input
  const warnings: string[] = []
  const from = input.fiscalFrom ?? `${year}-01-01`
  const to = input.fiscalTo ?? `${year}-12-31`
  const entries = input.entries
    .filter(e => e.lines.length && e.booking_date >= from && e.booking_date <= to)
    .sort((a, b) => (a.entry_no ?? 0) - (b.entry_no ?? 0) || a.booking_date.localeCompare(b.booking_date))
  if (!entries.length)
    throw new Error(
      `Brak zaksięgowanych dowodów w roku ${year}. JPK_KR_PD tworzy się z zamkniętych ksiąg (bez bufora).`,
    )

  // konta i obroty
  const byNumber = new Map(input.accounts.map(a => [a.number, a]))
  type Acc = { number: string; boWn: number; boMa: number; wn: number; ma: number }
  const acc = new Map<string, Acc>()
  const touch = (n: string) => {
    if (!acc.has(n)) acc.set(n, { number: n, boWn: 0, boMa: 0, wn: 0, ma: 0 })
    return acc.get(n)!
  }
  for (const e of entries) {
    for (const l of e.lines) {
      const a = touch(l.account_number)
      const v = round2(Math.abs(l.amount))
      const wn = (l.side === 'Wn') === l.amount >= 0
      if (e.journal === 'BO') wn ? (a.boWn += v) : (a.boMa += v)
      else wn ? (a.wn += v) : (a.ma += v)
    }
  }

  const sortedAcc = [...acc.values()].sort((a, b) => a.number.localeCompare(b.number, 'pl', { numeric: true }))
  const unknown: string[] = []
  const zois = sortedAcc
    .map(a => {
      const own = byNumber.get(a.number)
      const syn = synthetic(a.number)
      const parent = own && syn === a.number ? undefined : byNumber.get(syn)
      if (!own && !parent) unknown.push(a.number)
      const info: JpkKrAccount = own ?? {
        number: a.number,
        name: parent?.name ?? a.number,
        type: parent?.type ?? 'aktywno-pasywne',
      }
      const m = accountMarkers(info, parent)
      const saldo = round2(a.boWn + a.wn - a.boMa - a.ma)
      const parentId = syn === a.number ? a.number.charAt(0) : syn
      return (
        '<ZOiS7>' +
        el('S_1', tok(a.number)) +
        el('S_2', tok(info.name || a.number)) +
        el('S_3', parentId) +
        el('S_4', amt(a.boWn)) +
        el('S_5', amt(a.boMa)) +
        el('S_6', amt(a.wn)) +
        el('S_7', amt(a.ma)) +
        el('S_8', amt(a.wn)) +
        el('S_9', amt(a.ma)) +
        el('S_10', amt(saldo > 0 ? saldo : 0)) +
        el('S_11', amt(saldo < 0 ? -saldo : 0)) +
        el('S_12_1', m.poz) +
        (m.poz2 ? el('S_12_2', m.poz2) : '') +
        (m.pd ? el('S_12_3', m.pd) : '') +
        '</ZOiS7>'
      )
    })
    .join('')
  if (unknown.length)
    warnings.push(
      `Konta spoza planu kont: ${unknown.slice(0, 10).join(', ')}${unknown.length > 10 ? '…' : ''}. Dodaj je do planu kont.`,
    )
  const inne = sortedAcc.filter(a => {
    const own = byNumber.get(a.number)
    const parent = byNumber.get(synthetic(a.number))
    return accountMarkers(own ?? { number: a.number, name: '', type: '' }, parent).poz === 'INNE'
  })
  if (inne.length)
    warnings.push(
      `Konta ze znacznikiem INNE (bez dopasowania): ${inne
        .slice(0, 10)
        .map(a => a.number)
        .join(', ')}. Ustaw znacznik w tabeli znaczników kont.`,
    )

  // kontrahenci
  const parties = new Map<string, { name: string; nip: string }>()
  const addParty = (nip?: string | null, name?: string | null) => {
    const code = partyCode(nip, name)
    if (!code) return null
    if (!parties.has(code)) parties.set(code, { name: tok(name || code), nip: cleanNip(nip) })
    return code
  }

  // dziennik
  let z = 0
  let sumD = 0
  let sumWn = 0
  let sumMa = 0
  let noKsef = 0
  const journal = entries
    .map((e, i) => {
      const code = addParty(e.counterparty_nip, e.counterparty_name)
      for (const l of e.lines) addParty(l.counterparty_nip, l.counterparty_name)
      const [jName, docType] = JOURNAL_NAMES[e.journal] ?? [e.journal, 'Dowód księgowy']
      const value = round2(
        e.lines.reduce((t, l) => t + ((l.side === 'Wn') === l.amount >= 0 ? Math.abs(l.amount) : 0), 0),
      )
      sumD += value
      const ksef = e.ksef_number && KSEF_RE.test(e.ksef_number) ? e.ksef_number : null
      if (e.journal === 'SPR' && !ksef) noKsef++
      const lines = e.lines
        .map(l => {
          z++
          const v = round2(Math.abs(l.amount))
          const wn = (l.side === 'Wn') === l.amount >= 0
          if (wn) sumWn += v
          else sumMa += v
          return (
            '<KontoZapis>' +
            el('Z_1', String(z)) +
            el('Z_2', tok(l.description || e.description || e.doc_number, 512)) +
            el('Z_3', tok(l.account_number)) +
            (wn ? el('Z_4', amt(v)) : el('Z_7', amt(v))) +
            '</KontoZapis>'
          )
        })
        .join('')
      return (
        '<Dziennik>' +
        el('D_1', String(e.entry_no ?? i + 1)) +
        el('D_2', jName) +
        (code ? el('D_3', tok(code)) : '') +
        el('D_4', tok(e.doc_number || 'bez numeru')) +
        el('D_5', docType) +
        el('D_6', e.operation_date || e.doc_date) +
        el('D_7', e.doc_date) +
        el('D_8', e.booking_date) +
        el('D_9', tok(e.posted_by_name || 'Księgowa')) +
        el('D_10', tok(e.description || e.doc_number, 512)) +
        el('D_11', amt(value)) +
        (ksef ? el('D_12', ksef) : '') +
        lines +
        '</Dziennik>'
      )
    })
    .join('')
  if (noKsef)
    warnings.push(
      `${noKsef} dowodów sprzedaży bez numeru KSeF (D_12). Jeśli faktura była wystawiona w KSeF, numer jest wymagany.`,
    )

  const kontrahenci = [...parties.entries()]
    .map(
      ([code, p]) =>
        '<Kontrahent>' +
        el('T_1', tok(code)) +
        (p.nip ? el('T_2', NIP_RE.test(p.nip) ? 'PL' : '') + el('T_3', tok(p.nip, 50)) : '') +
        '</Kontrahent>',
    )
    .join('')

  // Rpd
  const rpd = rpdAmounts(input, entries)

  const now = input.now ?? new Date()
  const adres = jpkAdresPol(s)
  const regon = String(subject.regon ?? '').replace(/\D/g, '')

  const xml =
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    `<JPK xmlns="${JPK_KR_PD_NS}" xmlns:etd="${JPK_KR_PD_ETD}">` +
    '<Naglowek>' +
    '<KodFormularza kodSystemowy="JPK_KR_PD (1)" wersjaSchemy="1-1">JPK_KR_PD</KodFormularza>' +
    '<WariantFormularza>1</WariantFormularza>' +
    `<CelZlozenia>${input.purpose === 2 ? 2 : 1}</CelZlozenia>` +
    el('DataWytworzeniaJPK', now.toISOString().slice(0, 19) + 'Z') +
    el('DataOd', from) +
    el('DataDo', to) +
    el('RokDataOd', from) +
    el('RokDataDo', to) +
    '<DomyslnyKodWaluty>PLN</DomyslnyKodWaluty>' +
    el('KodUrzedu', s.tax_office_code) +
    '</Naglowek>' +
    '<Podmiot1>' +
    '<IdentyfikatorPodmiotu>' +
    el('etd:NIP', cleanNip(subject.nip)) +
    el('etd:PelnaNazwa', tok(subject.name, 240)) +
    (/^(\d{9}|\d{14})$/.test(regon) ? el('etd:REGON', regon) : '') +
    '</IdentyfikatorPodmiotu>' +
    `<Adres>${adres}</Adres>` +
    (subject.estonian ? '<Znacznik_EST>1</Znacznik_EST>' : '') +
    '</Podmiot1>' +
    kontrahenci +
    `<ZOiS>${zois}</ZOiS>` +
    journal +
    '<Ctrl>' +
    el('C_1', String(entries.length)) +
    el('C_2', amt(sumD)) +
    el('C_3', String(z)) +
    el('C_4', amt(sumWn)) +
    el('C_5', amt(sumMa)) +
    '</Ctrl>' +
    '<RPD>' +
    rpd.map((v, i) => el(`K_${i + 1}`, amt(v))).join('') +
    '</RPD>' +
    '</JPK>'

  if (Math.abs(sumWn - sumMa) >= 0.01)
    warnings.push(`Suma Wn (${amt(sumWn)}) różni się od sumy Ma (${amt(sumMa)}). Sprawdź dowody.`)
  return {
    xml,
    entries: entries.length,
    lines: z,
    debit: round2(sumWn),
    credit: round2(sumMa),
    accounts: sortedAcc.length,
    warnings,
    rpd,
  }
}

/**
 * RPD K_1…K_8 z kont oznaczonych znacznikiem PD (obroty roku bez BO i ZAM) i z korekt podatkowych CIT:
 * K_1 PD1 (przychody zwolnione), K_2 PD2 + korekty NPNP, K_3 PD3, K_4 PD4 + korekty NKUP, K_5 PD5,
 * K_6 PD6 + korekty „dodatkowe KUP” (koszty z lat ubiegłych), K_7 korekty „dodatkowe przychody”, K_8 0.
 */
export function rpdAmounts(input: Pick<JpkKrInput, 'accounts' | 'adjustments'>, entries: JpkKrEntry[]): number[] {
  const byNumber = new Map(input.accounts.map(a => [a.number, a]))
  const k = [0, 0, 0, 0, 0, 0, 0, 0]
  for (const e of entries) {
    if (e.journal === 'BO' || e.journal === 'ZAM') continue
    for (const l of e.lines) {
      const own = byNumber.get(l.account_number)
      const parent = byNumber.get(synthetic(l.account_number))
      const pd = accountMarkers(
        own ?? { number: l.account_number, name: '', type: '' },
        own === parent ? undefined : parent,
      ).pd
      if (!pd) continue
      const idx = Number(pd.match(/^PD(\d)/)?.[1] ?? 0)
      if (!idx) continue
      const wn = (l.side === 'Wn') === l.amount >= 0
      const v = Math.abs(l.amount)
      // przychody (PD1–PD3) liczymy po stronie Ma, koszty (PD4–PD8) po stronie Wn
      const revenue = idx <= 3
      const signed = revenue ? (wn ? -v : v) : wn ? v : -v
      const slot = idx === 7 || idx === 8 ? -1 : idx - 1
      if (slot >= 0) k[slot] += signed
    }
  }
  for (const a of input.adjustments ?? []) {
    if (a.kind === 'npnp') k[1] += a.amount
    else if (a.kind === 'nkup') k[3] += a.amount
    else if (a.kind === 'kup') k[5] += a.amount
    else if (a.kind === 'przychod') k[6] += a.amount
  }
  return k.map(v => round2(Math.max(0, v)))
}

/** Adres siedziby w układzie JPK (etd:TAdresPolski1) – wspólny dla JPK_KR_PD i JPK_ST_KR. */
export function jpkAdresPol(a: JpkKrSettings): string {
  return (
    '<AdresPol>' +
    '<etd:KodKraju>PL</etd:KodKraju>' +
    el('etd:Wojewodztwo', tok(a.voivodeship, 36).toUpperCase()) +
    el('etd:Powiat', tok(a.county, 36)) +
    el('etd:Gmina', tok(a.commune, 36)) +
    el('etd:Ulica', tok(a.street, 65)) +
    el('etd:NrDomu', tok(a.house_no, 9)) +
    el('etd:NrLokalu', tok(a.flat_no, 10)) +
    el('etd:Miejscowosc', tok(a.city, 56)) +
    el('etd:KodPocztowy', tok(a.postal_code, 8)) +
    '</AdresPol>'
  )
}
