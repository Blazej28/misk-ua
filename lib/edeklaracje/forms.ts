/**
 * Deklaracje do bramki e-Deklaracje (MF) w aktualnych strukturach XML:
 * - PIT-4R(13) – wzór CRWDE 2023/11/07/12978 (płatnik, roczna deklaracja zaliczek),
 * - PIT-11(29) – wzór CRWDE 2024/10/15/13535 (informacja o dochodach podatnika, jedna na osobę),
 * - CIT-8(35)  – wzór CRWDE 2026/10/16/14409 (zeznanie CIT za lata od 2026) z załącznikiem CIT-8/O(20),
 *   gdy są straty z lat ubiegłych albo darowizny do odliczenia.
 * Funkcje są czyste: dane dostarcza lib/edeklaracje/sources-server.ts, wysyłka – lib/edeklaracje/gateway.ts.
 * CIT-8 obejmuje typowy przypadek spółki: przychody i koszty z innych źródeł, stawka 9% albo 19%, zaliczki
 * miesięczne / kwartalne / uproszczone, strata z lat ubiegłych i darowizny. Zyski kapitałowe, ulgi (B+R, IP Box…)
 * i pozostałe załączniki trzeba dopisać poza programem.
 */

import { round2 } from '@/lib/utils'
import { xmlEscape } from '@/lib/xml-text'

export const PIT4R_NS = 'http://crd.gov.pl/wzor/2023/11/07/12978/'
export const PIT11_NS = 'http://crd.gov.pl/wzor/2024/10/15/13535/'
export const CIT8_NS = 'http://crd.gov.pl/wzor/2026/10/16/14409/'
export const ETD_2022 = 'http://crd.gov.pl/xml/schematy/dziedzinowe/mf/2022/09/13/eD/DefinicjeTypy/'
const ETD_2024 = 'http://crd.gov.pl/xml/schematy/dziedzinowe/mf/2024/07/08/eD/DefinicjeTypy/'
const CIT8O_NS = 'http://crd.gov.pl/xml/schematy/dziedzinowe/mf/2026/10/01/eD/CIT8O/'

export interface Payer {
  nip: string
  /** spółka / osoba prawna */
  name: string
  /** płatnik – osoba fizyczna (JDG): imię, nazwisko i data urodzenia zamiast nazwy */
  person?: { firstName: string; lastName: string; birthDate: string } | null
  taxOffice: string
}

export interface DeclarationOut {
  xml: string
  fileName: string
  label: string
  warnings: string[]
}

export const esc = xmlEscape
export const tok = (v: unknown, n: number) => {
  const s = String(v ?? '')
    .replace(/\s+/g, ' ')
    .trim()
  return s.length > n ? s.slice(0, n) : s
}
export const el = (name: string, v: unknown) =>
  v === null || v === undefined || v === '' ? '' : `<${name}>${esc(v)}</${name}>`
/** kwota z groszami (TKwota2Nieujemna) */
export const k2 = (n: number) => Math.max(0, round2(n)).toFixed(2)
/** kwota w pełnych złotych (TKwotaCNieujemna) */
export const kc = (n: number) => String(Math.max(0, Math.round(n)))
export const digits = (v: unknown) => String(v ?? '').replace(/\D/g, '')

function payerXml(p: Payer, rola: string, etdPrefix = 'etd') {
  const nip = digits(p.nip)
  if (p.person)
    return (
      `<Podmiot1 rola="${rola}"><OsobaFizyczna>` +
      `<${etdPrefix}:NIP>${nip}</${etdPrefix}:NIP>` +
      `<${etdPrefix}:ImiePierwsze>${esc(tok(p.person.firstName, 30).toUpperCase())}</${etdPrefix}:ImiePierwsze>` +
      `<${etdPrefix}:Nazwisko>${esc(tok(p.person.lastName, 81).toUpperCase())}</${etdPrefix}:Nazwisko>` +
      `<${etdPrefix}:DataUrodzenia>${p.person.birthDate}</${etdPrefix}:DataUrodzenia>` +
      '</OsobaFizyczna></Podmiot1>'
    )
  return `<Podmiot1 rola="${rola}"><OsobaNiefizyczna><NIP>${nip}</NIP><PelnaNazwa>${esc(tok(p.name, 240))}</PelnaNazwa></OsobaNiefizyczna></Podmiot1>`
}

export function missingPayer(p: Payer): string[] {
  const out: string[] = []
  if (!/^\d{10}$/.test(digits(p.nip))) out.push('NIP płatnika')
  if (!/^\d{4}$/.test(p.taxOffice)) out.push('kod urzędu skarbowego')
  if (p.person) {
    if (!p.person.firstName.trim() || !p.person.lastName.trim()) out.push('imię i nazwisko właściciela')
    if (!/^\d{4}-\d{2}-\d{2}$/.test(p.person.birthDate)) out.push('data urodzenia właściciela')
  } else if (!p.name.trim()) out.push('nazwa płatnika')
  return out
}

// ───────────────────────────── PIT-4R(13) ─────────────────────────────

export interface Pit4rMonth {
  month: number
  /** zaliczki od wynagrodzeń ze stosunku pracy (art. 32), w zł */
  employment: number
  /** liczba podatników, od których płatnik pobrał zaliczki z art. 32 */
  employmentPayers: number
  /** zaliczki od umów zlecenia / o dzieło (art. 41), w zł */
  civil: number
}

export function buildPit4r(input: {
  payer: Payer
  year: number
  months: Pit4rMonth[]
  correction?: boolean
}): DeclarationOut {
  const { payer, year } = input
  const warnings: string[] = []
  const m = (i: number) => input.months.find(x => x.month === i) ?? { employment: 0, employmentPayers: 0, civil: 0 }
  const pos: Record<string, string> = {}
  for (let i = 1; i <= 12; i++) {
    const r = m(i)
    const emp = Math.round(r.employment)
    const civ = Math.round(r.civil)
    const sum = emp + civ
    // wiersz 1: liczba podatników i zaliczki (I–VI: P_10–15 i P_16–21, VII–XII: P_22–27 i P_28–33)
    if (emp > 0 || r.employmentPayers > 0) {
      pos[`P_${i <= 6 ? 9 + i : 15 + i}`] = String(Math.max(1, r.employmentPayers))
      pos[`P_${i <= 6 ? 15 + i : 21 + i}`] = kc(emp)
    }
    // wiersz 3: art. 41 (P_46–57); wiersz 5: suma (P_70–81); wiersz 10: do przekazania (P_122–133)
    if (civ > 0) pos[`P_${45 + i}`] = kc(civ)
    if (sum > 0) {
      pos[`P_${69 + i}`] = kc(sum)
      pos[`P_${121 + i}`] = kc(sum)
    }
    // wiersz 12: należny podatek do wpłaty (P_146–157), obowiązkowy dla każdego miesiąca
    pos[`P_${145 + i}`] = kc(sum)
  }
  pos.P_158 = '2'
  if (!input.months.some(x => x.employment || x.civil))
    warnings.push(`Brak pobranych zaliczek w ${year} r. – deklaracja będzie zerowa.`)
  const order = (k: string) => Number(k.slice(2))
  const body = Object.keys(pos)
    .sort((a, b) => order(a) - order(b))
    .map(k => `<${k}>${pos[k]}</${k}>`)
    .join('')
  const xml =
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    `<Deklaracja xmlns="${PIT4R_NS}" xmlns:etd="${ETD_2022}">` +
    '<Naglowek>' +
    '<KodFormularza kodSystemowy="PIT-4R (13)" kodPodatku="PIT" rodzajZobowiazania="P" wersjaSchemy="1-0E">PIT-4R</KodFormularza>' +
    '<WariantFormularza>13</WariantFormularza>' +
    `<CelZlozenia poz="P_6">${input.correction ? 2 : 1}</CelZlozenia>` +
    `<Rok>${year}</Rok>` +
    `<KodUrzedu>${payer.taxOffice}</KodUrzedu>` +
    '</Naglowek>' +
    payerXml(payer, 'Płatnik') +
    `<PozycjeSzczegolowe>${input.correction ? '<P_7>1</P_7>' : ''}${body}</PozycjeSzczegolowe>` +
    '<Pouczenia>1</Pouczenia>' +
    '</Deklaracja>'
  return {
    xml,
    fileName: `PIT-4R-${digits(payer.nip)}-${year}${input.correction ? '-korekta' : ''}.xml`,
    label: `PIT-4R za ${year}${input.correction ? ' (korekta)' : ''}`,
    warnings,
  }
}

// ───────────────────────────── PIT-11(29) ─────────────────────────────

export interface Pit11Part {
  revenue: number
  costs: number
  advance: number
  social: number
  health: number
}

export interface Pit11Input {
  payer: Payer
  year: number
  /** urząd skarbowy podatnika (wg miejsca zamieszkania) */
  taxOffice: string
  person: {
    firstName: string
    lastName: string
    pesel?: string | null
    birthDate?: string | null
    street?: string | null
    postalCode?: string | null
    city?: string | null
  }
  employment: Pit11Part
  /** zlecenia (bez umów o dzieło) */
  mandate: Pit11Part
  /** umowy o dzieło */
  task: Pit11Part
  exempt: { employment: number; civil: number }
  /** podstawowe koszty (250 zł/mies.) albo podwyższone (300 zł/mies.) – poz. 28 */
  monthsWorked: number
  correction?: boolean
  number?: number
}

/** Data urodzenia z numeru PESEL (YYYY-MM-DD). */
export function birthFromPesel(pesel: string): string | null {
  const p = digits(pesel)
  if (p.length !== 11) return null
  let yy = Number(p.slice(0, 2))
  let mm = Number(p.slice(2, 4))
  const dd = Number(p.slice(4, 6))
  const century = mm > 80 ? 1800 : mm > 60 ? 2200 : mm > 40 ? 2100 : mm > 20 ? 2000 : 1900
  mm = mm % 20
  yy += century
  if (mm < 1 || mm > 12 || dd < 1 || dd > 31) return null
  return `${yy}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`
}

/** „Prosta 1/2” → ulica, dom, lokal */
export function splitStreet(v: string | null | undefined): { street: string; house: string; flat: string } {
  const s = String(v ?? '').trim()
  const m = s.match(/^(.*?)\s*(\d+[A-Za-z]?)(?:\s*(?:\/|m\.?|lok\.?)\s*(\w+))?$/)
  if (!m) return { street: s, house: '', flat: '' }
  return { street: m[1].replace(/^ul\.?\s*/i, '').trim(), house: m[2], flat: m[3] ?? '' }
}

export function missingPit11(i: Pick<Pit11Input, 'person' | 'taxOffice'>): string[] {
  const out: string[] = []
  const pesel = digits(i.person.pesel)
  if (pesel.length !== 11) out.push('PESEL')
  if (!i.person.firstName.trim() || !i.person.lastName.trim()) out.push('imię i nazwisko')
  if (!(i.person.birthDate || birthFromPesel(pesel))) out.push('data urodzenia')
  if (!String(i.person.city ?? '').trim()) out.push('miejscowość zamieszkania')
  if (!/^\d{4}$/.test(i.taxOffice)) out.push('urząd skarbowy pracownika')
  return out
}

export function buildPit11(input: Pit11Input): DeclarationOut {
  const { payer, person, year } = input
  const warnings: string[] = []
  const pesel = digits(person.pesel)
  const birth = person.birthDate || birthFromPesel(pesel) || ''
  const row = (nums: [string, string, string, string?], p: Pit11Part) => {
    const income = Math.max(0, round2(p.revenue - p.costs))
    const [rev, cost, inc, adv] = nums
    return (
      `<${rev}>${k2(p.revenue)}</${rev}>` +
      (p.costs > 0 ? `<${cost}>${k2(p.costs)}</${cost}>` : '') +
      `<${inc}>${k2(income)}</${inc}>` +
      (adv ? `<${adv}>${kc(p.advance)}</${adv}>` : '')
    )
  }
  const youth = input.exempt.employment + input.exempt.civil > 0
  let body = '<P_11>1</P_11>'
  if (input.employment.revenue > 0) {
    const perMonth = input.monthsWorked ? input.employment.costs / input.monthsWorked : 0
    // wiersz 1 (P_29–33) albo wiersz 2 (P_36–40) – osoba do 26 lat, gdy pobierano zaliczki ponad limit ulgi
    const nums: [string, string, string, string] = youth
      ? ['P_36', 'P_37', 'P_38', 'P_40']
      : ['P_29', 'P_30', 'P_31', 'P_33']
    if (!youth && input.employment.costs > 0) body += `<P_28>${perMonth > 250.01 ? 2 : 1}</P_28>`
    body += row(nums, input.employment)
  }
  if (input.task.revenue > 0) body += row(['P_54', 'P_55', 'P_56', 'P_57'], input.task)
  if (input.mandate.revenue > 0)
    body += row(youth ? ['P_62', 'P_63', 'P_64', 'P_65'] : ['P_58', 'P_59', 'P_60', 'P_61'], input.mandate)
  const social = input.employment.social + input.mandate.social + input.task.social
  if (social > 0) body += `<P_95>${k2(social)}</P_95>`
  const exempt = round2(input.exempt.employment + input.exempt.civil)
  if (exempt > 0) {
    body += `<P_109>${k2(exempt)}</P_109>`
    if (input.exempt.employment > 0) body += `<P_110>${k2(input.exempt.employment)}</P_110>`
    if (input.exempt.civil > 0) body += `<P_111>${k2(input.exempt.civil)}</P_111>`
  }
  body += '<P_121>2</P_121>'
  const health = input.employment.health + input.mandate.health + input.task.health
  if (health > 0) body += `<P_122>${k2(health)}</P_122>`
  if (youth)
    warnings.push(
      `${person.firstName} ${person.lastName}: przychód zwolniony (ulga dla młodych) w poz. 109; przychody opodatkowane w wierszach „do 26. roku życia”. Sprawdź, czy osoba skończyła 26 lat w ${year} r. – przychody po urodzinach idą do wiersza 1 / 6.`,
    )
  const adr = splitStreet(person.street)
  const address =
    '<AdresZamieszkania rodzajAdresu="RAD">' +
    '<KodKraju poz="P_19A">PL</KodKraju>' +
    (adr.street ? `<Ulica poz="P_23">${esc(tok(adr.street, 65))}</Ulica>` : '') +
    (adr.house ? `<NrDomu poz="P_24">${esc(tok(adr.house, 9))}</NrDomu>` : '') +
    (adr.flat ? `<NrLokalu poz="P_25">${esc(tok(adr.flat, 10))}</NrLokalu>` : '') +
    `<Miejscowosc poz="P_26">${esc(tok(person.city, 56))}</Miejscowosc>` +
    (person.postalCode ? `<KodPocztowy poz="P_27">${esc(tok(person.postalCode, 8))}</KodPocztowy>` : '') +
    '</AdresZamieszkania>'
  const xml =
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    `<Deklaracja xmlns="${PIT11_NS}" xmlns:etd="${ETD_2024}">` +
    '<Naglowek>' +
    '<KodFormularza kodSystemowy="PIT-11 (29)" kodPodatku="PIT" rodzajZobowiazania="Z" wersjaSchemy="4-0E">PIT-11</KodFormularza>' +
    '<WariantFormularza>29</WariantFormularza>' +
    `<CelZlozenia poz="P_7">${input.correction ? 2 : 1}</CelZlozenia>` +
    `<Rok>${year}</Rok>` +
    `<KodUrzedu>${input.taxOffice}</KodUrzedu>` +
    '</Naglowek>' +
    payerXml(payer, 'Płatnik/Składający') +
    '<Podmiot2 rola="Podatnik"><OsobaFizyczna>' +
    `<PESEL>${pesel}</PESEL>` +
    `<ImiePierwsze>${esc(tok(person.firstName, 30).toUpperCase())}</ImiePierwsze>` +
    `<Nazwisko>${esc(tok(person.lastName, 81).toUpperCase())}</Nazwisko>` +
    `<DataUrodzenia>${birth}</DataUrodzenia>` +
    '</OsobaFizyczna>' +
    address +
    '</Podmiot2>' +
    `<PozycjeSzczegolowe>${input.number ? el('P_5', input.number) : ''}${body}</PozycjeSzczegolowe>` +
    '<Pouczenie>1</Pouczenie>' +
    '</Deklaracja>'
  const who = `${person.lastName}-${person.firstName}`.replace(/[^\p{L}\d-]+/gu, '')
  return {
    xml,
    fileName: `PIT-11-${year}-${who}${input.correction ? '-korekta' : ''}.xml`,
    label: `PIT-11 za ${year}: ${person.firstName} ${person.lastName}${input.correction ? ' (korekta)' : ''}`,
    warnings,
  }
}

// ───────────────────────────── CIT-8(35) ─────────────────────────────

export interface Cit8Input {
  subject: { nip: string; name: string }
  address: {
    voivodeship: string
    county: string
    commune: string
    street?: string | null
    house_no: string
    flat_no?: string | null
    city: string
    postal_code: string
  }
  taxOffice: string
  from: string
  to: string
  rate: 9 | 19
  method: 'monthly' | 'quarterly' | 'simplified'
  /** przychody i koszty podatkowe (po NKUP / NPNP), inne źródła */
  taxRevenue: number
  taxCosts: number
  lossDeduction: number
  /** dane straty do CIT-8/O (rok poniesienia, wysokość, odliczone wcześniej) – wymagane przy lossDeduction > 0 */
  loss?: { year: number; amount: number; deductedBefore: number } | null
  donations: number
  /** należne zaliczki za miesiące 1–12 (zł) */
  advances: number[]
  correction?: boolean
}

export function missingCit8(
  i: Pick<Cit8Input, 'subject' | 'address' | 'taxOffice' | 'lossDeduction' | 'loss'>,
): string[] {
  const out: string[] = []
  if (!/^\d{10}$/.test(digits(i.subject.nip))) out.push('NIP')
  if (!i.subject.name.trim()) out.push('nazwa firmy')
  if (!/^\d{4}$/.test(i.taxOffice)) out.push('kod urzędu skarbowego')
  for (const [k, l] of [
    ['voivodeship', 'województwo'],
    ['county', 'powiat'],
    ['commune', 'gmina'],
    ['house_no', 'numer domu'],
    ['city', 'miejscowość'],
    ['postal_code', 'kod pocztowy'],
  ] as const)
    if (!String(i.address[k] ?? '').trim()) out.push(l)
  if (i.lossDeduction > 0 && !(i.loss && i.loss.year >= 2014 && i.loss.amount > 0))
    out.push('rok i wysokość straty z lat ubiegłych (do załącznika CIT-8/O)')
  return out
}

export function buildCit8(input: Cit8Input): DeclarationOut {
  const warnings: string[] = []
  const a = input.address
  const rev = round2(input.taxRevenue)
  const cost = round2(input.taxCosts)
  const diff = round2(rev - cost)
  const income = Math.max(0, diff)
  const loss = Math.max(0, -diff)
  const lossDed = Math.min(income, round2(input.lossDeduction))
  const donations = Math.min(round2(input.donations), round2(income * 0.1))
  const otherDed = donations
  const totalDed = round2(lossDed + otherDed)
  const base = Math.max(0, round2(income - totalDed))
  const baseC = Math.round(base)
  const tax = round2((baseC * input.rate) / 100)
  const taxC = Math.round(tax)
  const adv = Array.from({ length: 12 }, (_, i) => Math.max(0, Math.round(input.advances[i] ?? 0)))
  const advSum = adv.reduce((t, x) => t + x, 0)
  const withO = lossDed > 0 || otherDed > 0

  const p: string[] = []
  const add = (k: string, v: string) => p.push(`<${k}>${v}</${k}>`)
  if (input.correction) add('P_8', '1')
  add('P_26', '3')
  if (input.method === 'quarterly') add('P_28', '1')
  if (input.method === 'simplified') add('P_29', '1')
  add('P_33', '2')
  if (withO) add('P_40', '1')
  // D. przychody i koszty – inne źródła przychodów
  add('P_53', k2(rev))
  add('P_60', k2(0))
  add('P_61', k2(rev))
  add('P_63', k2(cost))
  add('P_76', k2(0))
  add('P_77', k2(cost))
  add(diff >= 0 ? 'P_79' : 'P_81', k2(diff >= 0 ? income : loss))
  // E. odliczenia od dochodu (z CIT-8/O)
  if (withO) {
    add('P_99', k2(income))
    if (otherDed > 0) add('P_107', k2(otherDed))
    add('P_108', k2(0))
    add('P_109', k2(totalDed))
  }
  add('P_112', k2(0))
  add('P_113', k2(totalDed))
  add('P_114', k2(base))
  if (loss > 0) add('P_115', k2(loss))
  add('P_119', k2(0))
  add('P_120', k2(base))
  add('P_131', k2(base))
  if (loss > 0) add('P_132', k2(loss))
  add('P_138', kc(baseC))
  if (input.rate === 19) {
    add('P_139', kc(baseC))
    add('P_142_1', '1')
  } else {
    add('P_140', kc(baseC))
    add('P_142_2', '1')
  }
  if (loss > 0) add('P_141', k2(loss))
  add(input.rate === 19 ? 'P_143' : 'P_144', k2(tax))
  add('P_146', k2(tax))
  add('P_148', kc(taxC))
  // należne zaliczki: miesiące 1–6 → P_151–156, 7–12 → P_175–180
  for (let i = 0; i < 12; i++) if (adv[i] > 0) add(`P_${i < 6 ? 151 + i : 169 + i}`, kc(adv[i]))
  // F. podatek do zapłaty
  const tail: string[] = []
  if (taxC >= advSum) tail.push(`<P_247>${kc(taxC - advSum)}</P_247>`)
  else tail.push(`<P_248>${kc(advSum - taxC)}</P_248>`)
  tail.push(taxC >= advSum ? `<P_259>${kc(taxC - advSum)}</P_259>` : `<P_260>${kc(advSum - taxC)}</P_260>`)
  for (const k of ['P_315', 'P_316', 'P_317', 'P_318', 'P_320', 'P_321']) tail.push(`<${k}>2</${k}>`)

  let zal = ''
  if (withO) {
    const l = input.loss
    const lossRow =
      lossDed > 0 && l
        ? `<P_120>${l.year}</P_120><P_121>${k2(l.amount)}</P_121>${l.deductedBefore > 0 ? `<P_122>${k2(l.deductedBefore)}</P_122>` : ''}<P_123>${k2(lossDed)}</P_123><P_140>${k2(lossDed)}</P_140>`
        : ''
    const don = otherDed > 0 ? `<P_142>${k2(donations)}</P_142><P_150>${k2(donations)}</P_150>` : ''
    zal =
      '<Zalaczniki><cz8o:Zalacznik_CIT-8_O>' +
      '<cz8o:Naglowek>' +
      '<cz8o:KodFormularza kodSystemowy="CIT8/O (20)" wersjaSchemy="2-0E">CIT-8/O</cz8o:KodFormularza>' +
      '<cz8o:WariantFormularza>20</cz8o:WariantFormularza>' +
      `<cz8o:OkresOd poz="P_4">${input.from}</cz8o:OkresOd><cz8o:OkresDo poz="P_5">${input.to}</cz8o:OkresDo>` +
      '</cz8o:Naglowek>' +
      '<cz8o:PozycjeSzczegolowe>' +
      lossRow.replace(/<(\/?)P_/g, '<$1cz8o:P_') +
      don.replace(/<(\/?)P_/g, '<$1cz8o:P_') +
      `<cz8o:P_156>${k2(0)}</cz8o:P_156><cz8o:P_157>${k2(otherDed)}</cz8o:P_157>` +
      `<cz8o:P_158>${k2(0)}</cz8o:P_158><cz8o:P_159>${k2(totalDed)}</cz8o:P_159>` +
      `<cz8o:P_164>${k2(0)}</cz8o:P_164><cz8o:P_165>${k2(0)}</cz8o:P_165><cz8o:P_187>0.00</cz8o:P_187>` +
      '</cz8o:PozycjeSzczegolowe>' +
      '</cz8o:Zalacznik_CIT-8_O></Zalaczniki>'
  }
  if (input.donations > donations)
    warnings.push(`Darowizny ograniczone do 10% dochodu: odliczono ${k2(donations)} zł z ${k2(input.donations)} zł.`)

  const xml =
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    `<Deklaracja xmlns="${CIT8_NS}" xmlns:etd="${ETD_2022}"${withO ? ` xmlns:cz8o="${CIT8O_NS}"` : ''}>` +
    '<Naglowek>' +
    '<KodFormularza kodSystemowy="CIT-8 (35)" kodPodatku="CIT" rodzajZobowiazania="Z" wersjaSchemy="1-0E">CIT-8</KodFormularza>' +
    '<WariantFormularza>35</WariantFormularza>' +
    `<CelZlozenia poz="P_7">${input.correction ? 2 : 1}</CelZlozenia>` +
    `<OkresOd poz="P_4">${input.from}</OkresOd><OkresDo poz="P_5">${input.to}</OkresDo>` +
    `<KodUrzedu>${input.taxOffice}</KodUrzedu>` +
    '</Naglowek>' +
    '<Podmiot1 rola="Podatnik">' +
    `<OsobaNiefizyczna><etd:NIP>${digits(input.subject.nip)}</etd:NIP><etd:PelnaNazwa>${esc(tok(input.subject.name, 240))}</etd:PelnaNazwa></OsobaNiefizyczna>` +
    '<AdresSiedziby rodzajAdresu="RAD"><AdresPol>' +
    '<KodKraju>PL</KodKraju>' +
    `<Wojewodztwo>${esc(tok(a.voivodeship, 36).toUpperCase())}</Wojewodztwo>` +
    `<Powiat>${esc(tok(a.county, 36))}</Powiat>` +
    `<Gmina>${esc(tok(a.commune, 36))}</Gmina>` +
    (a.street ? `<Ulica>${esc(tok(a.street, 65))}</Ulica>` : '') +
    `<NrDomu>${esc(tok(a.house_no, 9))}</NrDomu>` +
    (a.flat_no ? `<NrLokalu>${esc(tok(a.flat_no, 10))}</NrLokalu>` : '') +
    `<Miejscowosc>${esc(tok(a.city, 56))}</Miejscowosc>` +
    `<KodPocztowy>${esc(tok(a.postal_code, 8))}</KodPocztowy>` +
    '</AdresPol></AdresSiedziby>' +
    '</Podmiot1>' +
    `<PozycjeSzczegolowe>${p.join('')}${tail.join('')}</PozycjeSzczegolowe>` +
    '<Pouczenia>1</Pouczenia>' +
    zal +
    '</Deklaracja>'
  const y = input.to.slice(0, 4)
  return {
    xml,
    fileName: `CIT-8-${digits(input.subject.nip)}-${y}${input.correction ? '-korekta' : ''}.xml`,
    label: `CIT-8 za ${y}${input.correction ? ' (korekta)' : ''}`,
    warnings,
  }
}

/** Dane autoryzujące (osoba fizyczna) dopisywane na końcu deklaracji przed wysyłką bez podpisu. */
export function withAuthData(
  xml: string,
  a: { nip?: string; pesel?: string; firstName: string; lastName: string; birthDate: string; amount: number },
): string {
  // osoba bez działalności podpisuje PESEL-em (dane autoryzujące wg SIG-2008: NIP albo PESEL)
  const id = digits(a.pesel) ? `<podp:PESEL>${digits(a.pesel)}</podp:PESEL>` : `<podp:NIP>${digits(a.nip)}</podp:NIP>`
  const auth =
    '<podp:DaneAutoryzujace xmlns:podp="http://e-deklaracje.mf.gov.pl/Repozytorium/Definicje/Podpis/">' +
    id +
    `<podp:ImiePierwsze>${esc(a.firstName.trim().toUpperCase())}</podp:ImiePierwsze>` +
    `<podp:Nazwisko>${esc(a.lastName.trim().toUpperCase())}</podp:Nazwisko>` +
    `<podp:DataUrodzenia>${a.birthDate}</podp:DataUrodzenia>` +
    `<podp:Kwota>${k2(a.amount)}</podp:Kwota>` +
    '</podp:DaneAutoryzujace>'
  return xml.replace(/<\/Deklaracja>\s*$/, `${auth}</Deklaracja>`)
}
