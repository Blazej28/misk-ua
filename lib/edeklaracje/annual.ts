/**
 * Roczne zeznania PIT przedsiębiorcy do bramki e-Deklaracje (MF), wzory za rok podatkowy 2026:
 * - PIT-28(28) – wzór CRWDE 2026/09/14/14369 (ryczałt), z PIT/O(31), gdy są ulgi,
 * - PIT-36L(21) – wzór CRWDE 2026/09/17/14379 (liniowy), z PIT/B(23) i PIT/O(31), gdy są ulgi,
 * - PIT-36(32) – wzór CRWDE 2026/10/13/14405 (skala; etat i zlecenia, dzieci, małżonek), z PIT/B(23) i PIT/O(31).
 * Kwoty liczy ten sam silnik co ekran „Roczne PIT” (lib/pit/annual.ts). Gdy pozycje pliku nie dają tego samego wyniku
 * albo zeznanie wymaga czegoś, czego tu nie ma (np. PIT/BR, dane obdarowanych), plik nie powstaje i mówimy dlaczego.
 */
import {
  applyExemption,
  childReliefParts,
  computeAnnual,
  ratesAfterExemption,
  ryczaltSplit,
  type AnnualFiling,
  type AnnualInput,
  type ExemptionKind,
  type IncomeKind,
  type ReliefKey,
} from '@/lib/pit/annual'
import { birthDateFromPesel, peselChecksumOk } from '@/lib/hr/pesel'
import { scaleTaxExact } from '@/lib/pit/advances'
import { pitParams } from '@/lib/pit/params'
import { round2 } from '@/lib/utils'
import { digits, el, esc, ETD_2022, k2, kc, tok, type DeclarationOut } from './forms'

export const PIT28_NS = 'http://crd.gov.pl/wzor/2026/09/14/14369/'
export const PIT36L_NS = 'http://crd.gov.pl/wzor/2026/09/17/14379/'
export const PIT36_NS = 'http://crd.gov.pl/wzor/2026/10/13/14405/'
export const PIT37_NS = 'http://crd.gov.pl/wzor/2026/09/11/14366/'
const MF = 'http://crd.gov.pl/xml/schematy/dziedzinowe/mf/'
const PITO28_NS = `${MF}2026/08/24/eD/PITO28/`
const PITO36L_NS = `${MF}2026/08/24/eD/PITO36LX/`
const PITO36_NS = `${MF}2026/08/24/eD/PITO3X/`
const PITB36_NS = `${MF}2026/08/27/eD/PITB36/`
const PITB36L_NS = `${MF}2026/08/27/eD/PITB36X/`

/** Rok, dla którego mamy opublikowane wzory. Kolejny rok = nowe wzory MF. */
export const ANNUAL_FILING_YEAR = 2026
export const ANNUAL_FILING_FORMS = ['PIT-28', 'PIT-36L', 'PIT-36'] as const
export type AnnualFilingForm = (typeof ANNUAL_FILING_FORMS)[number]
export const canFileAnnual = (form: string, year: number) =>
  year === ANNUAL_FILING_YEAR && (ANNUAL_FILING_FORMS as readonly string[]).includes(form)
/** Konto prywatne: PIT-28 (najem prywatny) i PIT-37 (etat, umowy). */
export const canFilePersonal = (form: string, year: number) =>
  year === ANNUAL_FILING_YEAR && (form === 'PIT-28' || form === 'PIT-37')

export interface AnnualDeclarationInput {
  nip: string
  /** osoba bez działalności (konto prywatne, najem prywatny w PIT-28): identyfikatorem jest PESEL zamiast NIP */
  pesel?: string
  input: AnnualInput
  /** udział w dochodach (%) z ustawień PIT; poniżej 100 = spółka, potrzebne dane spółki */
  incomeShare?: number
}

const MONTH_SUM = (a: number[]) => a.reduce((s, v) => s + Math.round(Number(v) || 0), 0)
const num = (v: unknown) => Math.max(0, Number(v) || 0)

/** Czego brakuje, żeby wysłać zeznanie (dane do uzupełnienia w karcie „Dane do wysyłki”). */
export function missingAnnual(d: AnnualDeclarationInput): string[] {
  const f = d.input.filing
  if (!f) return ['dane do wysyłki (karta „Dane do wysyłki do urzędu”)']
  const out: string[] = []
  if (usesPesel(d)) {
    if (!validPesel(d.pesel)) out.push('PESEL podatnika')
  } else if (!/^\d{10}$/.test(digits(d.nip))) out.push('NIP firmy')
  if (!f.firstName?.trim() || !f.lastName?.trim()) out.push('imię i nazwisko podatnika')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f.birthDate ?? '')) out.push('data urodzenia podatnika')
  if (!/^\d{4}$/.test(f.taxOffice ?? '')) out.push('kod urzędu skarbowego (4 cyfry)')
  else if (/^\d{2}7\d$|^1436$/.test(f.taxOffice))
    out.push('kod zwykłego urzędu skarbowego (zeznania PIT nie przyjmuje urząd wyspecjalizowany)')
  if (d.input.form !== 'PIT-36L') {
    const a = f.address
    if (!a?.voivodeship?.trim()) out.push('województwo')
    if (!a?.county?.trim()) out.push('powiat')
    if (!a?.commune?.trim()) out.push('gmina')
    if (!a?.city?.trim()) out.push('miejscowość')
    if (!a?.houseNo?.trim()) out.push('numer domu')
    if (!/^\d{2}-\d{3}$/.test(a?.postalCode?.trim() ?? '')) out.push('kod pocztowy (00-000)')
  }
  if (d.input.form === 'PIT-36' || d.input.form === 'PIT-37') {
    const x = d.input.deductions ?? {}
    if (num(x.donations) || num(x.donationsChurch)) {
      const list = f.donees ?? []
      if (!list.length) out.push('obdarowani (nazwa, KRS albo NIP i kwota każdej darowizny)')
      list.forEach((g, i) => {
        if (!g.name?.trim()) out.push(`nazwa obdarowanego ${i + 1}`)
        if (!/^\d{10}$/.test(digits(g.id))) out.push(`KRS albo NIP obdarowanego ${i + 1} (10 cyfr)`)
        if (!(num(g.amount) > 0)) out.push(`kwota darowizny dla obdarowanego ${i + 1}`)
      })
    }
    if (d.input.exemption?.kind === 'rodzina4' && (d.input.children ?? []).length < 4)
      out.push('co najmniej czworo dzieci z PESEL-em (ulga dla rodzin 4+)')
  }
  if (d.input.form === 'PIT-36' || d.input.form === 'PIT-37') {
    if (d.input.spouse) {
      const s = f.spouse
      if (!s?.firstName?.trim() || !s.lastName?.trim()) out.push('imię i nazwisko małżonka')
      if (!validPesel(s?.pesel)) out.push('PESEL małżonka')
    }
    // zeznania zapisane, zanim pojawiło się pole „Rodzaj”
    if (d.input.employment?.some(e => !e.kind)) out.push('rodzaj przychodu z PIT-11 (etat albo zlecenie)')
    const kids = d.input.children ?? []
    kids.forEach((c, i) => {
      if (!validPesel(c.pesel)) out.push(`PESEL dziecka ${i + 1}`)
    })
    if (new Set(kids.map(c => digits(c.pesel))).size < kids.length) out.push('różne numery PESEL dzieci')
  }
  const iban = cleanIban(f.iban)
  if (iban && !validIban(iban)) out.push('poprawny numer rachunku do zwrotu')
  const krs = String(d.input.oppKrs ?? '').trim()
  if (krs && !/^\d{10}$/.test(krs)) out.push('KRS organizacji (10 cyfr)')
  return out
}

/** Dlaczego tego zeznania program nie wyśle (trzeba je złożyć w e-Urzędzie Skarbowym). */
export function unsupportedAnnual(d: AnnualDeclarationInput): string | null {
  const i = d.input
  const x = i.deductions ?? {}
  if (!canFileAnnual(i.form, i.year) && !canFilePersonal(i.form, i.year))
    return `Program wysyła PIT-28, PIT-36, PIT-36L i PIT-37 za ${ANNUAL_FILING_YEAR} r. (formularz ${i.form} za ${i.year} r. jeszcze nie).`
  if (i.form === 'PIT-37') {
    if (num(i.spouse?.deductions?.donations)) return 'Darowizny małżonka wymagają w PIT/O danych obdarowanych.'
    if (i.singleParent && !i.spouse && !i.children?.length)
      return 'Rozliczenie osoby samotnie wychowującej dziecko wymaga dodania dziecka.'
    if (num(x.housingInterest) || num(x.housingTax)) return 'Ulgi mieszkaniowe wymagają załącznika PIT/D.'
    if (num(x.otherIncome)) return 'Inne dochody mają w PIT-37 osobny wiersz z przychodem i kosztami.'
    if (num(x.rnd)) return 'Ulga B+R nie dotyczy PIT-37.'
    if (!i.employment?.length) return 'Zeznanie nie ma przychodów z PIT-11.'
    return null
  }
  if (!i.business) return 'Zeznanie nie ma danych z działalności.'
  if ((d.incomeShare ?? 100) !== 100)
    return 'Podatnik ma udział w spółce (mniej niż 100% dochodu). Zeznanie wymaga danych spółki.'
  if (num(x.rnd)) return 'Ulga B+R wymaga załącznika PIT/BR.'
  if (i.form === 'PIT-28' && (num(x.donations) || num(x.donationsChurch) || num(x.bloodLiters)))
    return 'Darowizny i krwiodawstwo wymagają w PIT/O danych obdarowanych.'
  if (i.exemption && (i.form !== 'PIT-28' || i.exemption.kind === 'rodzina4'))
    return 'Zwolnienie przychodu do 85 528 zł w tym zeznaniu trzeba wpisać ręcznie.'
  if (i.form === 'PIT-36') {
    if (num(x.housingInterest) || num(x.housingTax)) return 'Ulgi mieszkaniowe wymagają załącznika PIT/D.'
    if (num(x.otherIncome)) return 'Inne dochody (np. najem) mają w PIT-36 osobne wiersze z przychodem i kosztami.'
    if (num(i.spouse?.deductions?.donations)) return 'Darowizny małżonka wymagają w PIT/O danych obdarowanych.'
    if (i.singleParent && !i.spouse && !i.children?.length)
      return 'Rozliczenie osoby samotnie wychowującej dziecko wymaga dodania dziecka.'
  }
  if (i.form === 'PIT-28')
    for (const r of Object.keys(ratesOf(i)))
      if (!(isPrivateRental(i) ? RENT_POS : RATE_POS)[r]) return `Stawka ryczałtu ${r}% nie jest obsługiwana.`
  return null
}

export function cleanIban(v: unknown) {
  const s = String(v ?? '')
    .replace(/[\s-]/g, '')
    .toUpperCase()
  return /^\d{26}$/.test(s) ? `PL${s}` : s
}
const validPesel = (v: unknown) => {
  const s = String(v ?? '').trim()
  return /^\d{11}$/.test(s) && peselChecksumOk(s) && !!birthDateFromPesel(s)
}
/** Najem prywatny w PIT-28 (konto prywatne): przychód idzie do części C.3, nie do działalności. */
export const isPrivateRental = (i: AnnualInput) => i.form === 'PIT-28' && !!(i as { rent?: unknown }).rent
/** PESEL zamiast NIP: PIT-37 (etat, umowy) i PIT-28 z samym najmem prywatnym (osoba bez firmy). */
export const usesPesel = (d: AnnualDeclarationInput) =>
  !!digits(d.pesel) && (d.input.form === 'PIT-37' || (!digits(d.nip) && isPrivateRental(d.input)))
/** Identyfikator podatnika w pliku i w danych autoryzujących. */
export const taxpayerId = (d: AnnualDeclarationInput) =>
  usesPesel(d) ? { pesel: digits(d.pesel) } : { nip: digits(d.nip) }

export function validIban(iban: string) {
  if (!/^PL\d{26}$/.test(iban)) return false
  let rest = 0
  for (const c of `${iban.slice(4)}2521${iban.slice(2, 4)}`) rest = (rest * 10 + Number(c)) % 97
  return rest === 1
}

/** Pozycje w układzie wzoru: przy zapisie idą w kolejności dodania. */
class Positions {
  private out: string[] = []
  constructor(private prefix = '') {}
  private put(n: number | string, v: string) {
    const t = `${this.prefix}P_${n}`
    this.out.push(`<${t}>${esc(v)}</${t}>`)
  }
  /** kwota z groszami, zawsze */
  req(n: number | string, v: number) {
    this.put(n, k2(v))
  }
  /** kwota z groszami, tylko gdy niezerowa */
  opt(n: number, v: number) {
    if (round2(v) > 0) this.put(n, k2(v))
  }
  /** pełne złote */
  zl(n: number, v: number) {
    this.put(n, kc(v))
  }
  zlOpt(n: number, v: number) {
    if (Math.round(v) > 0) this.put(n, kc(v))
  }
  text(n: number | string, v: string) {
    this.put(n, v)
  }
  flag(n: number | string, on: unknown) {
    if (on) this.put(n, '1')
  }
  group(n: string, inner: Positions) {
    const t = `${this.prefix}P_${n}`
    this.out.push(`<${t} typ="G">${inner}</${t}>`)
  }
  toString() {
    return this.out.join('')
  }
}

const person = (d: AnnualDeclarationInput, f: AnnualFiling, prefix: string, birthAttr = '') =>
  (usesPesel(d)
    ? `<${prefix}PESEL>${digits(d.pesel)}</${prefix}PESEL>`
    : `<${prefix}NIP>${digits(d.nip)}</${prefix}NIP>`) +
  `<${prefix}ImiePierwsze>${esc(tok(f.firstName, 30).toUpperCase())}</${prefix}ImiePierwsze>` +
  `<${prefix}Nazwisko>${esc(tok(f.lastName, 81).toUpperCase())}</${prefix}Nazwisko>` +
  `<${prefix}DataUrodzenia${birthAttr}>${f.birthDate}</${prefix}DataUrodzenia>`

const homeAddress = (f: AnnualFiling) => {
  const a = f.address!
  return (
    '<AdresZamieszkania rodzajAdresu="RAD"><AdresPol><KodKraju>PL</KodKraju>' +
    `<Wojewodztwo>${esc(tok(a.voivodeship, 36).toUpperCase())}</Wojewodztwo>` +
    `<Powiat>${esc(tok(a.county, 36))}</Powiat><Gmina>${esc(tok(a.commune, 36))}</Gmina>` +
    el('Ulica', tok(a.street, 65)) +
    `<NrDomu>${esc(tok(a.houseNo, 9))}</NrDomu>` +
    el('NrLokalu', tok(a.flatNo, 10)) +
    `<Miejscowosc>${esc(tok(a.city, 56))}</Miejscowosc><KodPocztowy>${esc(tok(a.postalCode, 8))}</KodPocztowy>` +
    '</AdresPol></AdresZamieszkania>'
  )
}

const header = (form: string, attrs: string, variant: number, year: number, f: AnnualFiling, poz = 'P_6') =>
  '<Naglowek>' +
  `<KodFormularza ${attrs}>${form}</KodFormularza>` +
  `<WariantFormularza>${variant}</WariantFormularza>` +
  `<CelZlozenia poz="${poz}">${f.correction ? 2 : 1}</CelZlozenia>` +
  `<Rok>${year}</Rok>` +
  `<KodUrzedu>${f.taxOffice}</KodUrzedu>` +
  '</Naglowek>'

/** Załącznik PIT/O: część B (odliczenia od dochodu / przychodu). Zwraca XML i sumę części B. */
function pitO(d: AnnualDeclarationInput, f: AnnualFiling, amounts: Partial<Record<ReliefKey, number>>, ns: string) {
  const kod = ns === PITO28_NS ? 'PPE/OD (31)' : 'PPL/OD (31)'
  const p = new Positions('zo:')
  const order: [ReliefKey, number][] = [
    ['rehab', 23],
    ['internet', 27],
    ['thermo', 29],
    ['ikze', 31],
  ]
  let total = 0
  for (const [k, n] of order) {
    p.opt(n, amounts[k] ?? 0)
    total = round2(total + (amounts[k] ?? 0))
  }
  if (!total) return { xml: '', total: 0 }
  p.req(42, total)
  p.req(57, 0)
  return {
    total,
    xml:
      '<zo:Zalacznik_PIT_O>' +
      `<zo:Naglowek><zo:KodFormularza kodSystemowy="${kod}" wersjaSchemy="1-0E">PIT/O</zo:KodFormularza>` +
      '<zo:WariantFormularza>31</zo:WariantFormularza></zo:Naglowek>' +
      `<zo:Podmiot1 rola="Podatnik">${person(d, f, 'etd:')}</zo:Podmiot1>` +
      `<zo:PozycjeSzczegolowe>${p}</zo:PozycjeSzczegolowe>` +
      '</zo:Zalacznik_PIT_O>',
  }
}

class AnnualMismatch extends Error {}
/** Suma z pliku musi zgadzać się z wynikiem na ekranie; inaczej nic nie wychodzi do urzędu. */
function same(what: string, xml: number, screen: number) {
  if (Math.abs(xml - screen) >= 0.005)
    throw new AnnualMismatch(
      `Pozycja „${what}” w pliku (${k2(xml)} zł) różni się od wyniku zeznania (${k2(screen)} zł). Otwórz zeznanie i zapisz je ponownie.`,
    )
}

function advances(f: AnnualFiling, declared: number) {
  const row = (a?: number[]) => Array.from({ length: 12 }, (_, i) => Math.round(num(a?.[i])))
  const due = row(f.advancesDue)
  const paid = row(f.advancesPaid)
  const total = MONTH_SUM(paid)
  if (total !== Math.round(declared))
    throw new AnnualMismatch(
      `Wpłacone zaliczki za miesiące (${total} zł) nie zgadzają się z kwotą „Zaliczki wpłacone” w zeznaniu (${Math.round(declared)} zł).`,
    )
  return { due, paid, dueTotal: MONTH_SUM(due), paidTotal: total }
}

const out = (form: string, d: AnnualDeclarationInput, xml: string, warnings: string[]): DeclarationOut => ({
  xml,
  fileName: `${form}-${usesPesel(d) ? digits(d.pesel) : digits(d.nip)}-${d.input.year}${d.input.filing?.correction ? '-korekta' : ''}.xml`,
  label: `${form} za ${d.input.year}${d.input.filing?.correction ? ' (korekta)' : ''}`,
  warnings,
})

const reliefs = (r: ReturnType<typeof computeAnnual>, who: 'taxpayer' | 'spouse' = 'taxpayer') => {
  const m: Partial<Record<ReliefKey, number>> = {}
  for (const i of r.reliefItems ?? []) if ((i.who ?? 'taxpayer') === who) m[i.key] = round2((m[i.key] ?? 0) + i.amount)
  return m
}

// ───────────────────────────── PIT-28(28) ─────────────────────────────

/** Stawka → numery pozycji: przychód własny, razem, udział, odliczenia F.1 i F.2, po odliczeniach, G, podstawa, ryczałt. */
const RATE_POS: Record<string, readonly number[]> = {
  '3': [26, 52, 76, 109, 121, 132, 173, 197, 212],
  '5.5': [27, 53, 77, 110, 122, 133, 174, 198, 213],
  '8.5': [28, 55, 79, 112, 123, 135, 175, 200, 215],
  '10': [29, 56, 80, 113, 124, 136, 176, 201, 216],
  '12': [30, 57, 81, 114, 125, 137, 177, 202, 217],
  '12.5': [31, 59, 83, 116, 126, 139, 178, 204, 219],
  '14': [32, 60, 84, 117, 127, 140, 179, 205, 220],
  '15': [33, 61, 85, 118, 128, 141, 180, 206, 221],
  '17': [34, 62, 86, 119, 129, 142, 181, 207, 222],
}

/** Najem prywatny (część C.3 i osobne wiersze stawek 8,5% i 12,5% „dot. najmu”); kolejność jak w RATE_POS. */
const RENT_POS: Record<string, readonly number[]> = {
  '8.5': [46, 54, 78, 111, 123, 134, 175, 199, 214],
  '12.5': [47, 58, 82, 115, 126, 138, 178, 203, 218],
}

function ratesOf(i: AnnualInput): Record<string, number> {
  const b = i.business!
  const r = b.revenueByRate && Object.keys(b.revenueByRate).length ? b.revenueByRate : { '8.5': b.revenue }
  return Object.fromEntries(Object.entries(r).filter(([, v]) => round2(v) > 0))
}

export function buildPit28(d: AnnualDeclarationInput): DeclarationOut {
  const f = d.input.filing!
  const res = computeAnnual(d.input)
  const p = pitParams(d.input.year)
  const b = d.input.business!
  const amounts = reliefs(res)
  const o = pitO(d, f, amounts, PITO28_NS)

  // Przychody po zwolnieniu (ulga na powrót, dla seniorów), jak w silniku
  const exempt = res.exemptRevenue ?? 0
  const rates = ratesAfterExemption(ratesOf(d.input), exempt)
  const revenue = round2(Object.values(rates).reduce((s, v) => s + v, 0))
  const loss = Math.min(revenue, round2(Math.max(0, num(b.lossDeduction))))
  const social = Math.min(round2(revenue - loss), round2(num(b.social)))
  const deductions = Math.min(revenue, round2(loss + social + o.total))
  const health = Math.min(round2(revenue - deductions), round2(num(b.health) * p.ryczaltHealthDeductShare))
  const parts = ryczaltSplit(rates, loss + num(b.social) + o.total, num(b.health) * p.ryczaltHealthDeductShare).sort(
    (x, y) => x.rate - y.rate,
  )
  const rental = isPrivateRental(d.input)
  const POS = rental ? RENT_POS : RATE_POS
  const at = (i: number, v: (x: (typeof parts)[number]) => number, put: (n: number, v: number) => void) => {
    for (const x of parts) if (v(x) > 0) put(POS[String(x.rate)][i], v(x))
  }

  const x = new Positions()
  const req = (n: number, v: number) => x.req(n, v)
  x.flag(7, f.correction)
  if (exempt > 0) {
    const n = d.input.exemption!.kind === 'powrot' ? 20 : 24
    x.flag(n, true)
    x.req(n + 1, exempt)
  }
  if (revenue > 0) {
    at(0, r => r.revenue, req)
    x.req(rental ? 48 : 35, revenue)
    at(1, r => r.revenue, req)
    x.req(63, revenue)
    at(2, r => r.share, req)
  }
  x.opt(97, loss)
  x.opt(98, social)
  x.opt(99, o.total)
  x.req(100, revenue - deductions)
  x.opt(104, deductions)
  if (health > 0) {
    x.req(105, health)
    x.req(107, health)
  }
  at(3, r => r.deduction, req)
  at(4, r => r.health, req)
  at(5, r => r.after, req)
  const after = round2(parts.reduce((s, r) => s + r.after, 0))
  same('Łączne przychody po odliczeniach', after, round2(revenue - deductions - health))
  x.req(144, after)
  at(6, r => r.after, req)
  if (after > 0) x.req(183, after)
  at(
    7,
    r => r.base,
    (n, v) => x.zl(n, v),
  )
  at(8, r => r.tax, req)
  const tax = round2(parts.reduce((s, r) => s + r.tax, 0))
  const due = Math.round(tax)
  same('Należny ryczałt', due, res.taxDue)
  x.req(224, tax)
  x.req(228, tax)
  x.req(230, tax)
  x.zl(232, due)
  const adv = advances(f, res.advances)
  x.zl(236, adv.paidTotal)
  const diff = due - adv.paidTotal
  same('Ryczałt do zapłaty', Math.max(0, diff), res.toPay)
  if (diff >= 0) x.zl(237, diff)
  else x.zl(238, -diff)
  adv.due.forEach((v, i) => x.zlOpt(239 + i, v))
  if (res.opp > 0) {
    x.text(253, String(d.input.oppKrs).trim())
    x.text(254, res.opp.toFixed(1))
    x.flag(256, f.oppConsent)
  }
  x.flag(259, o.xml)
  x.flag(267, f.quarterly)
  if (f.iban) x.text('271_1', cleanIban(f.iban))

  const xml =
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    `<Deklaracja xmlns="${PIT28_NS}" xmlns:etd="${ETD_2022}"${o.xml ? ` xmlns:zo="${PITO28_NS}"` : ''}>` +
    header(
      'PIT-28',
      'kodSystemowy="PIT-28 (28)" kodPodatku="PPE" rodzajZobowiazania="Z" wersjaSchemy="1-1E"',
      28,
      d.input.year,
      f,
    ) +
    `<Podmiot1 rola="Podatnik"><OsobaFizyczna>${person(d, f, '', ' poz="P_10"')}</OsobaFizyczna>` +
    `${homeAddress(f)}</Podmiot1>` +
    `<PozycjeSzczegolowe>${x}</PozycjeSzczegolowe>` +
    '<Pouczenia>1</Pouczenia>' +
    (o.xml ? `<Zalaczniki>${o.xml}</Zalaczniki>` : '') +
    '</Deklaracja>'
  return out('PIT-28', d, xml, revenue ? [] : ['Zeznanie nie ma przychodów.'])
}

// ───────────────────────────── PIT-36L(21) ─────────────────────────────

/** PIT/B: działalność prowadzona samodzielnie, razem i po doliczeniu (bez doliczeń z IP Box). */
function pitBXml(revenue: number, costs: number, income: number, loss: number, podmiot: string) {
  const zb = new Positions('zb:')
  for (const [r, c, i, l] of [
    [7, 8, 9, 10],
    [22, 23, 24, 25],
    [30, 31, 32, 33],
  ]) {
    zb.req(r, revenue)
    zb.req(c, costs)
    if (loss > 0) zb.req(l, loss)
    else zb.req(i, income)
  }
  return (
    '<zb:Zalacznik_PIT_B>' +
    '<zb:Naglowek><zb:KodFormularza kodSystemowy="PIT/B (23)" wersjaSchemy="1-0E">PIT/B</zb:KodFormularza>' +
    '<zb:WariantFormularza>23</zb:WariantFormularza></zb:Naglowek>' +
    podmiot +
    `<zb:PozycjeSzczegolowe>${zb}</zb:PozycjeSzczegolowe></zb:Zalacznik_PIT_B>`
  )
}

/** Miesiąc → pozycje należnej i zapłaconej zaliczki. */
const ADVANCE_POS = Array.from({ length: 12 }, (_, i) => (i < 6 ? [85 + i, 103 + i] : [103 + i, 124 + i]))

export function buildPit36L(d: AnnualDeclarationInput): DeclarationOut {
  const f = d.input.filing!
  const res = computeAnnual(d.input)
  const p = pitParams(d.input.year)
  const b = d.input.business!
  const amounts = reliefs(res)
  const o = pitO(d, f, amounts, PITO36L_NS)
  const revenue = round2(num(b.revenue))
  const costs = round2(num(b.costs))
  const income = Math.max(0, round2(revenue - costs))
  const loss = Math.max(0, round2(costs - revenue))
  const adv = advances(f, res.advances)
  const x = new Positions()

  // Odliczenia w kolejności pozycji; razem nie więcej niż dochód
  let left = income
  const take = (v: number) => {
    const t = Math.min(left, round2(v))
    left = round2(left - t)
    return t
  }
  const oldLoss = take(num(b.lossDeduction))
  const social = take(num(b.social))
  const health = take(Math.min(num(b.health), p.linearHealthLimit))

  x.flag(7, f.correction)
  x.flag(17, f.quarterly)
  x.req(28, revenue)
  x.req(29, costs)
  x.req(30, income)
  x.opt(31, loss)
  x.zl(32, adv.dueTotal)
  if (oldLoss > 0) {
    x.text(38, 'pozarolnicza działalność gospodarcza')
    x.req(39, oldLoss)
  }
  x.opt(40, social)
  x.opt(41, health)
  x.opt(42, take(o.total))
  x.opt(44, take(amounts.prototype ?? 0))
  x.opt(45, take(amounts.expansion ?? 0))
  x.opt(46, take(amounts.csr ?? 0))
  x.opt(49, take(amounts.robotics ?? 0))
  x.req(50, left)
  x.opt(55, loss)
  x.req(67, left)
  x.req(70, left)
  x.req(72, left)
  const base = Math.round(left)
  same('Podstawa obliczenia podatku', base, res.base)
  x.zl(73, base)
  const tax = round2(base * p.linearRate)
  const due = Math.round(tax)
  same('Podatek należny', due, res.taxDue)
  x.req(74, tax)
  x.req(78, tax)
  x.req(80, tax)
  x.zl(81, due)
  x.zl(82, adv.dueTotal)
  if (due >= adv.dueTotal) x.zl(83, due - adv.dueTotal)
  else x.zl(84, adv.dueTotal - due)
  ADVANCE_POS.forEach(([dueAt, paidAt], i) => {
    x.zlOpt(dueAt, adv.due[i])
    x.zlOpt(paidAt, adv.paid[i])
  })
  x.zl(115, adv.dueTotal)
  x.zl(136, adv.paidTotal)
  x.zl(137, adv.paidTotal)
  const diff = due - adv.paidTotal
  same('Podatek do zapłaty', Math.max(0, diff), res.toPay)
  if (diff >= 0) x.req(145, diff)
  else x.req(146, -diff)
  if (res.opp > 0) {
    x.text(172, String(d.input.oppKrs).trim())
    x.text(173, res.opp.toFixed(1))
    x.flag(175, f.oppConsent)
  }
  x.flag(178, true)
  x.flag(185, o.xml)
  if (f.iban) x.text('192_1', cleanIban(f.iban))

  const pitB = pitBXml(revenue, costs, income, loss, '')
  const xml =
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    `<Deklaracja xmlns="${PIT36L_NS}" xmlns:etd="${ETD_2022}" xmlns:zb="${PITB36L_NS}"${o.xml ? ` xmlns:zo="${PITO36L_NS}"` : ''}>` +
    header(
      'PIT-36L',
      'kodSystemowy="PIT36L (21)" kodPodatku="PPL" rodzajZobowiazania="Z" wersjaSchemy="2-0E"',
      21,
      d.input.year,
      f,
    ) +
    `<Podmiot1 rola="Podatnik"><OsobaFizyczna>${person(d, f, '', ' poz="P_10"')}</OsobaFizyczna></Podmiot1>` +
    `<PozycjeSzczegolowe>${x}</PozycjeSzczegolowe>` +
    `<Zalaczniki>${pitB}${o.xml}</Zalaczniki>` +
    '<Pouczenia>1</Pouczenia>' +
    '</Deklaracja>'
  return out('PIT-36L', d, xml, revenue || costs ? [] : ['Zeznanie nie ma przychodów ani kosztów.'])
}

// ───────────────────────────── PIT-36(32) ─────────────────────────────

const ADVANCE_POS_36 = Array.from({ length: 12 }, (_, i) => (i < 6 ? [310 + i, 328 + i] : [328 + i, 349 + i]))
/** Wiersz źródła: przychód, koszty, dochód, strata, zaliczka (podatnik; małżonek ma te same pola 62 numery dalej). */
const ROW_ETAT = [77, 78, 79, 80, 81] as const
const ROW_ZLECENIE = [98, 99, 100, 101, 102] as const
const ROW_FIRMA = [87, 88, 89, 90, 91] as const
const SPOUSE = 62

interface SourceRow {
  revenue: number
  costs: number
  advance: number
}

/** PIT/O z kolumnami podatnika i małżonka oraz ulgą na dzieci. */
function pitO36(
  d: AnnualDeclarationInput,
  own: Partial<Record<ReliefKey, number>>,
  spouse: Partial<Record<ReliefKey, number>>,
  childUsed: number,
) {
  const f = d.input.filing!
  const p = new Positions('zo:')
  // Darowizny: pożytek publiczny i krwiodawstwo (razem do 6%), kościelna działalność charytatywna (odrębna ustawa)
  const given = num(d.input.deductions?.donations)
  const taken = own.donations ?? 0
  const opp = Math.min(taken, given)
  const church = own.donationsChurch ?? 0
  p.opt(11, opp)
  p.opt(15, round2(taken - opp))
  p.opt(21, church)
  if (opp || church)
    for (const g of f.donees ?? []) {
      const e = new Positions('zo:')
      e.text('D1', tok(g.name, 240))
      e.text('D2', digits(g.id))
      e.text('D4', 'PL')
      e.req('D5', num(g.amount))
      p.group('D', e)
    }
  let a = round2(taken + church)
  let b = 0
  for (const [k, n] of [
    ['rehab', 23],
    ['internet', 27],
    ['thermo', 29],
    ['ikze', 31],
  ] as [ReliefKey, number][]) {
    p.opt(n, own[k] ?? 0)
    p.opt(n + 1, spouse[k] ?? 0)
    a = round2(a + (own[k] ?? 0))
    b = round2(b + (spouse[k] ?? 0))
  }
  const children = own.children ?? 0
  const four = d.input.exemption?.kind === 'rodzina4'
  if (!a && !b && !children && !four) return { xml: '', own: 0, spouse: 0 }
  p.opt(42, a)
  p.opt(43, b)
  if (children) {
    const kids = d.input.children ?? []
    p.text(48, String(kids.length))
    p.flag(49, kids.length === 1 && kids[0].disabled)
    p.req('48A', children)
    p.req(50, childUsed)
  }
  if (children || four) {
    const kids = d.input.children ?? []
    const parts = children ? childReliefParts(kids) : []
    kids.forEach((c, i) => {
      if (!parts[i] && !four) return
      const e = new Positions('zo:')
      e.text('E1', digits(c.pesel))
      if (parts[i]) {
        e.text('E5', String(Math.min(12, Math.max(1, Math.round(c.months)))))
        e.req('E7', parts[i])
      }
      e.flag('E9', four)
      e.text('E11', '1')
      p.group('E', e)
    })
  }
  p.req(57, childUsed)
  if (d.input.spouse) p.req(58, 0)
  return {
    own: a,
    spouse: b,
    xml:
      '<zo:Zalacznik_PIT_O>' +
      '<zo:Naglowek><zo:KodFormularza kodSystemowy="PIT/OD (31)" wersjaSchemy="1-0E">PIT/O</zo:KodFormularza>' +
      '<zo:WariantFormularza>31</zo:WariantFormularza></zo:Naglowek>' +
      `<zo:Podmiot1 rola="Podatnik">${person(d, f, 'etd:')}</zo:Podmiot1>` +
      (d.input.spouse ? `<zo:Podmiot2 rola="Małżonek">${spousePerson(f, 'etd:')}</zo:Podmiot2>` : '') +
      `<zo:PozycjeSzczegolowe>${p}</zo:PozycjeSzczegolowe></zo:Zalacznik_PIT_O>`,
  }
}

const spousePerson = (f: AnnualFiling, prefix: string, birthAttr = '') => {
  const s = f.spouse!
  return (
    `<${prefix}PESEL>${digits(s.pesel)}</${prefix}PESEL>` +
    `<${prefix}ImiePierwsze>${esc(tok(s.firstName, 30).toUpperCase())}</${prefix}ImiePierwsze>` +
    `<${prefix}Nazwisko>${esc(tok(s.lastName, 81).toUpperCase())}</${prefix}Nazwisko>` +
    `<${prefix}DataUrodzenia${birthAttr}>${birthDateFromPesel(s.pesel)}</${prefix}DataUrodzenia>`
  )
}

export function buildPit36(d: AnnualDeclarationInput): DeclarationOut {
  const i = d.input
  const f = i.filing!
  const res = computeAnnual(i)
  const p = pitParams(i.year)
  const b = i.business!
  const spouse = i.spouse ?? null
  const adv = advances(f, num(b.advancesPaid))
  const x = new Positions()

  // Źródła podatnika: etat i zlecenia z PIT-11, działalność
  const employment = (kind: IncomeKind): SourceRow | null => {
    const list = (i.employment ?? []).filter(e => (e.kind ?? 'etat') === kind)
    const sum = (k: 'revenue' | 'costs' | 'advance') => round2(list.reduce((s, e) => s + num(e[k]), 0))
    const r = { revenue: sum('revenue'), costs: sum('costs'), advance: sum('advance') }
    return r.revenue || r.costs || r.advance ? r : null
  }
  const total = { revenue: 0, costs: 0, income: 0, advance: 0 }
  const row = (pos: readonly number[], shift: number, r: SourceRow | null, t: typeof total, kind?: IncomeKind) => {
    if (!r) return
    const diff = round2(r.revenue - r.costs)
    const [rev, cost, inc, loss, due] = pos.map(n => n + shift)
    x.req(rev, r.revenue)
    x.opt(cost, r.costs)
    x.req(inc, Math.max(0, diff))
    x.opt(loss, -diff)
    x.zl(due, r.advance)
    if (kind === 'zlecenie') {
      x.req(due + 1, r.revenue)
      x.req(due + 2, r.costs)
    }
    t.revenue = round2(t.revenue + r.revenue)
    t.costs = round2(t.costs + r.costs)
    t.income = round2(t.income + Math.max(0, diff))
    t.advance += Math.round(r.advance)
  }
  const totals = (at: number, t: typeof total) => {
    x.req(at, t.revenue)
    x.opt(at + 1, t.costs)
    x.req(at + 2, t.income)
    x.zl(at + 3, t.advance)
  }

  const mode = spouse ? 2 : i.singleParent ? 4 : 1
  x.text(6, String(mode))
  x.flag(11, f.correction)
  x.flag(52, f.quarterly)
  const firm = { revenue: round2(num(b.revenue)), costs: round2(num(b.costs)), advance: adv.dueTotal }
  const firmIncome = Math.max(0, round2(firm.revenue - firm.costs))
  const firmLoss = Math.max(0, round2(firm.costs - firm.revenue))
  row(ROW_ETAT, 0, employment('etat'), total)
  row(ROW_FIRMA, 0, firm, total)
  row(ROW_ZLECENIE, 0, employment('zlecenie'), total, 'zlecenie')
  totals(135, total)
  const st = { revenue: 0, costs: 0, income: 0, advance: 0 }
  if (spouse) {
    const s = f.spouse!
    const zlecenie = s.kind === 'zlecenie'
    const r = { revenue: num(s.revenue), costs: num(s.costs), advance: num(spouse.advances) }
    if (r.revenue || r.advance)
      row(zlecenie ? ROW_ZLECENIE : ROW_ETAT, SPOUSE, r, st, zlecenie ? 'zlecenie' : undefined)
    totals(197, st)
    same('Dochód małżonka (przychód minus koszty)', st.income, round2(num(spouse.income)))
  }

  // Straty i składki
  const oldLoss = Math.min(firmIncome, round2(num(b.lossDeduction)))
  if (oldLoss > 0) {
    x.text('205_1', 'pozarolnicza działalność gospodarcza')
    x.req(206, oldLoss)
  }
  const socialAll = round2((i.employment ?? []).reduce((s, e) => s + num(e.social), 0) + num(b.social))
  const social = Math.min(round2(total.income - oldLoss), socialAll)
  const spouseSocial = spouse ? Math.min(st.income, round2(num(spouse.social))) : 0
  x.opt(208, social)
  x.opt(209, spouseSocial)
  let left = round2(total.income - oldLoss - social)
  let spouseLeft = round2(st.income - spouseSocial)
  x.req(210, left)
  if (spouse) x.req(211, spouseLeft)

  // Ulgi: PIT/O i pozycje dla firm
  const own = reliefs(res)
  const spouseReliefs = reliefs(res, 'spouse')
  const childUsed = round2(res.reliefs)
  const o = pitO36(d, own, spouseReliefs, childUsed)
  x.opt(212, o.own)
  x.opt(213, o.spouse)
  left = round2(left - o.own)
  spouseLeft = round2(spouseLeft - o.spouse)
  for (const [n, k] of [
    [216, 'prototype'],
    [218, 'expansion'],
    [220, 'csr'],
    [226, 'robotics'],
  ] as [number, ReliefKey][]) {
    x.opt(n, own[k] ?? 0)
    left = round2(left - (own[k] ?? 0))
  }
  const base = Math.max(0, left)
  const spouseBase = Math.max(0, spouseLeft)
  x.req(232, base)
  if (spouse) x.req(233, spouseBase)
  x.opt(246, firmLoss)
  for (const n of [280, 286, 290]) {
    x.req(n, base)
    if (spouse) x.req(n + 1, spouseBase)
  }
  same('Podstawa obliczenia podatku', Math.round(base), res.base)

  // Podatek: przy wspólnym rozliczeniu i samotnym rodzicu od połowy podstawy, razy dwa
  const joint = round2(base + spouseBase)
  const half = Math.round(mode === 1 ? joint : joint / 2)
  const tax = round2(scaleTaxExact(half, p) * (mode === 1 ? 1 : 2))
  const afterReliefs = round2(tax - childUsed)
  const due = Math.round(afterReliefs)
  same('Podatek należny', due, res.taxDue)
  x.req(292, joint)
  x.zl(295, half)
  x.req(296, tax)
  x.req(301, tax)
  x.opt(302, childUsed)
  x.req(304, afterReliefs)
  x.zl(306, due)
  const dueAdvances = total.advance + st.advance
  x.req(307, dueAdvances)
  if (due >= dueAdvances) x.req(308, due - dueAdvances)
  else x.req(309, dueAdvances - due)
  ADVANCE_POS_36.forEach(([dueAt, paidAt], m) => {
    if (!adv.due[m] && !adv.paid[m]) return
    x.zl(dueAt, adv.due[m])
    x.zl(paidAt, adv.paid[m])
  })
  x.zl(340, adv.dueTotal)
  x.zl(361, adv.paidTotal)

  // Zwrot niewykorzystanej ulgi na dzieci
  const refund = res.childRefund ?? 0
  if (refund > 0) {
    x.req(414, socialAll + (i.employment ?? []).reduce((s, e) => s + num(e.health), 0) + num(b.health))
    if (spouse) x.req(415, num(spouse.social) + num(spouse.health))
    x.req(416, (own.children ?? 0) - childUsed)
    x.req(418, refund)
  }
  // Wpłacone: zaliczki z PIT-11 (podatnik i małżonek) i wpłaty z działalności
  const paid = total.advance - adv.dueTotal + st.advance + adv.paidTotal
  x.zl(419, paid)
  const toPay = Math.max(0, due - paid)
  const over = Math.max(0, paid - due)
  if (due >= paid) x.req(433, toPay)
  const finalPay = Math.max(0, round2(toPay - refund))
  const finalRefund = Math.max(0, round2(over + refund - toPay))
  // Kolejność wzoru: poz. 433 albo 435, potem 434 i 436
  if (due < paid) x.req(435, over)
  if (refund > 0) x.req(434, finalPay)
  if (finalRefund > 0) x.req(436, finalRefund)
  same('Podatek do zapłaty', finalPay, res.toPay)
  same('Zwrot', finalRefund, res.refund)
  if (res.opp > 0) {
    x.text(510, String(i.oppKrs).trim())
    x.text(511, res.opp.toFixed(1))
    x.flag(513, f.oppConsent)
  }
  x.flag(516, true)
  x.flag(525, o.xml)
  if (f.iban) {
    x.flag('536_1', true)
    x.text('539_1', cleanIban(f.iban))
  }

  const pitB = pitBXml(
    firm.revenue,
    firm.costs,
    firmIncome,
    firmLoss,
    `<zb:Podmiot1>${person(d, f, 'etd:')}</zb:Podmiot1>`,
  )
  const xml =
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    `<Deklaracja xmlns="${PIT36_NS}" xmlns:etd="${ETD_2022}" xmlns:zb="${PITB36_NS}"${o.xml ? ` xmlns:zo="${PITO36_NS}"` : ''}>` +
    header(
      'PIT-36',
      'kodSystemowy="PIT-36 (32)" kodPodatku="PIT" rodzajZobowiazania="Z" wersjaSchemy="3-1E"',
      32,
      i.year,
      f,
      'P_10',
    ) +
    `<Podmiot1 rola="Podatnik"><OsobaFizyczna>${person(d, f, '', ' poz="P_14"')}</OsobaFizyczna>${homeAddress(f)}</Podmiot1>` +
    (spouse
      ? `<Podmiot2 rola="Małżonek"><OsobaFizyczna>${spousePerson(f, '', ' poz="P_26"')}</OsobaFizyczna></Podmiot2>`
      : '') +
    `<PozycjeSzczegolowe>${x}</PozycjeSzczegolowe>` +
    '<Oswiadczenie>1</Oswiadczenie><Pouczenia>1</Pouczenia>' +
    `<Zalaczniki>${pitB}${o.xml}</Zalaczniki>` +
    '</Deklaracja>'
  return out('PIT-36', d, xml, [])
}

// ───────────────────────────── PIT-37(31) ─────────────────────────────

/** Wiersze części D (podatnik): przychód, koszty, dochód, strata, zaliczka. */
const ROW37_ETAT = [52, 53, 54, 55, 56] as const
const ROW37_ZLECENIE = [62, 63, 64, 65, 66] as const

/** Zwolnienie (część D): rodzaj ulgi → pozycja kwadratu podatnika. */
const EXEMPT37: Record<ExemptionKind, number> = { mlodzi: 34, powrot: 36, rodzina4: 38, senior: 40 }
const SPOUSE37 = 37

/**
 * PIT-37 osoby bez działalności: etat i umowy z PIT-11, zwolnienia do 85 528 zł, wspólne rozliczenie z małżonkiem
 * albo jako samotny rodzic, ulgi z PIT/O (z darowiznami i ulgą na dzieci), zwrot niewykorzystanej ulgi, OPP i rachunek.
 */
export function buildPit37(d: AnnualDeclarationInput): DeclarationOut {
  const i = d.input
  const f = i.filing!
  const res = computeAnnual(i)
  const p = pitParams(i.year)
  const spouse = i.spouse ?? null
  const mode = spouse ? 2 : i.singleParent ? 4 : 1
  const x = new Positions()
  x.flag(8, f.correction)
  x.text(9, String(mode))

  // D. Przychody zwolnione (ulga dla młodych, na powrót, 4+, dla seniorów) – w części E tylko reszta
  const ex = applyExemption(i)
  const before = i.employment ?? []
  const exempt = (kind: IncomeKind) =>
    round2(before.reduce((s, e, n) => s + (e.kind === kind ? num(e.revenue) - num(ex.emp[n].revenue) : 0), 0))
  if (i.exemption && ex.total > 0) {
    x.flag(EXEMPT37[i.exemption.kind], true)
    x.opt(42, exempt('etat'))
    x.opt(44, exempt('zlecenie'))
    x.req(50, ex.total)
  }

  const sources = (kind: IncomeKind): SourceRow | null => {
    const list = ex.emp.filter(e => e.kind === kind)
    const sum = (k: 'revenue' | 'costs' | 'advance') => round2(list.reduce((s, e) => s + num(e[k]), 0))
    const r = { revenue: sum('revenue'), costs: sum('costs'), advance: sum('advance') }
    return r.revenue || r.costs || r.advance ? r : null
  }
  type Total = { revenue: number; costs: number; income: number; advance: number }
  const row = (pos: readonly number[], shift: number, r: SourceRow | null, t: Total, zlecenie = false) => {
    if (!r) return
    const diff = round2(r.revenue - r.costs)
    const [rev, cost, inc, loss, due] = pos.map(n => n + shift)
    x.req(rev, r.revenue)
    x.opt(cost, r.costs)
    x.req(inc, Math.max(0, diff))
    x.opt(loss, -diff)
    x.zl(due, r.advance)
    if (zlecenie) {
      x.req(due + 1, r.revenue)
      x.req(due + 2, r.costs)
    }
    t.revenue = round2(t.revenue + r.revenue)
    t.costs = round2(t.costs + r.costs)
    t.income = round2(t.income + Math.max(0, diff))
    t.advance += Math.round(r.advance)
  }
  const totals = (at: number, t: Total) => {
    x.req(at, t.revenue)
    x.opt(at + 1, t.costs)
    x.req(at + 2, t.income)
    x.zl(at + 3, t.advance)
  }
  const total: Total = { revenue: 0, costs: 0, income: 0, advance: 0 }
  row(ROW37_ETAT, 0, sources('etat'), total)
  row(ROW37_ZLECENIE, 0, sources('zlecenie'), total, true)
  totals(85, total)
  const st: Total = { revenue: 0, costs: 0, income: 0, advance: 0 }
  if (spouse) {
    const s = f.spouse!
    const zlecenie = s.kind === 'zlecenie'
    const r = { revenue: num(s.revenue), costs: num(s.costs), advance: num(spouse.advances) }
    if (r.revenue || r.advance) row(zlecenie ? ROW37_ZLECENIE : ROW37_ETAT, SPOUSE37, r, st, zlecenie)
    totals(85 + SPOUSE37, st)
    same('Dochód małżonka (przychód minus koszty)', st.income, round2(num(spouse.income)))
  }

  // F–G. Składki, odliczenia z PIT/O, podstawa i podatek
  const socialAll = round2(before.reduce((s, e) => s + num(e.social), 0))
  const social = Math.min(total.income, socialAll)
  const spouseSocial = spouse ? Math.min(st.income, round2(num(spouse.social))) : 0
  x.opt(126, social)
  x.opt(127, spouseSocial)
  const own = reliefs(res)
  const childUsed = round2(res.reliefs)
  const o = pitO36(d, own, reliefs(res, 'spouse'), childUsed)
  x.opt(128, o.own)
  x.opt(129, o.spouse)
  const ownAfter = Math.max(0, round2(total.income - social - o.own))
  const spouseAfter = Math.max(0, round2(st.income - spouseSocial - o.spouse))
  const after = round2(ownAfter + spouseAfter)
  x.req(131, after)
  const base = Math.round(mode === 1 ? after : after / 2)
  if (mode === 1) same('Podstawa obliczenia podatku', base, res.base)
  x.zl(133, base)
  const tax = round2(scaleTaxExact(base, p) * (mode === 1 ? 1 : 2))
  x.req(134, tax)
  x.opt(137, childUsed)
  const afterReliefs = round2(tax - childUsed)
  if (childUsed) x.req(139, afterReliefs)
  const due = Math.round(afterReliefs)
  same('Podatek należny', due, res.taxDue)
  x.zl(141, due)
  const paid = total.advance + st.advance
  const toPay = Math.max(0, due - paid)
  const over = Math.max(0, paid - due)
  if (due >= paid) x.zl(142, toPay)
  else x.zl(143, over)

  // J. Zwrot niewykorzystanej ulgi na dzieci (do wysokości składek)
  const refund = res.childRefund ?? 0
  if (refund > 0) {
    x.opt(144, round2(socialAll + before.reduce((s, e) => s + num(e.health), 0)))
    if (spouse) x.opt(145, round2(num(spouse.social) + num(spouse.health)))
    x.opt(146, round2((own.children ?? 0) - childUsed))
    x.req(148, refund)
    x.req(149, round2(over + refund))
  }
  same('Do zapłaty minus zwrot', round2(toPay - over - refund), round2(res.toPay - res.refund))
  if (res.opp > 0) {
    x.text(151, String(i.oppKrs).trim())
    x.text(152, res.opp.toFixed(1))
    x.flag(154, f.oppConsent)
  }
  x.flag(155, o.xml)
  if (f.iban) {
    x.flag('162_1', true)
    x.text('165_1', cleanIban(f.iban))
  }

  const xml =
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    `<Deklaracja xmlns="${PIT37_NS}" xmlns:etd="${ETD_2022}"${o.xml ? ` xmlns:zo="${PITO36_NS}"` : ''}>` +
    header(
      'PIT-37',
      'kodSystemowy="PIT-37 (31)" kodPodatku="PIT" rodzajZobowiazania="Z" wersjaSchemy="2-0E"',
      31,
      i.year,
      f,
      'P_7',
    ) +
    `<Podmiot1 rola="Podatnik"><OsobaFizyczna>${person(d, f, '', ' poz="P_12"')}</OsobaFizyczna>${homeAddress(f)}</Podmiot1>` +
    (spouse
      ? `<Podmiot2 rola="Małżonek"><OsobaFizyczna>${spousePerson(f, '', ' poz="P_24"')}</OsobaFizyczna></Podmiot2>`
      : '') +
    `<PozycjeSzczegolowe>${x}</PozycjeSzczegolowe>` +
    '<Oswiadczenie>1</Oswiadczenie><Pouczenia>1</Pouczenia>' +
    (o.xml ? `<Zalaczniki>${o.xml}</Zalaczniki>` : '') +
    '</Deklaracja>'
  return out('PIT-37', d, xml, total.revenue || ex.total ? [] : ['Zeznanie nie ma przychodów.'])
}

export function buildAnnual(d: AnnualDeclarationInput): DeclarationOut {
  if (d.input.form === 'PIT-37') return buildPit37(d)
  if (d.input.form === 'PIT-36') return buildPit36(d)
  return d.input.form === 'PIT-28' ? buildPit28(d) : buildPit36L(d)
}
