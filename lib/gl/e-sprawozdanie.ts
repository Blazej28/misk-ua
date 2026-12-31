/**
 * e-Sprawozdanie finansowe w złotych dla sprawozdań sporządzanych od 1.01.2026:
 * - jednostka mała: struktura SFJMAZ(2), wzór CRWDE 2025/08/07/13818 – bilans (zał. 5 UoR) i RZiS porównawczy,
 * - jednostka mikro: struktura SFJMIZ(2), wzór CRWDE 2025/08/12/13821 – bilans i RZiS z zał. 4 UoR
 *   oraz informacje uzupełniające do bilansu.
 * Kwoty z pozycji wyliczonych w lib/gl/ledger.ts.
 * Plik trzeba podpisać (kwalifikowany podpis albo profil zaufany) i złożyć w e-KRS / Szef KAS – poza aplikacją.
 * Funkcje są czyste, dane dostarcza trasa /api/ksiegowosc/e-sprawozdanie.
 */

import type { Statements } from './ledger'
import type { JpkKrSettings } from './jpk-kr-pd'
import { round2 } from '@/lib/utils'

export const ESF_NS = 'http://crd.gov.pl/wzor/2025/08/07/13818/'
export const ESF_MIKRO_NS = 'http://crd.gov.pl/wzor/2025/08/12/13821/'
const JMI_NS = 'http://crd.gov.pl/xml/schematy/dziedzinowe/mf/2025/07/31/eD/JednostkaMikroStruktury/'

/** Rodzaj jednostki: mikro (zał. 4 UoR) albo mała (zał. 5 UoR). */
export type EsfUnit = 'mikro' | 'mala'
const STR_NS = 'http://crd.gov.pl/xml/schematy/struktura/2009/11/16/'
const DTSF_NS = 'http://crd.gov.pl/xml/schematy/dziedzinowe/mf/2025/07/31/eD/StrukturyDanychSprFin/'
const JMA_NS = 'http://crd.gov.pl/xml/schematy/dziedzinowe/mf/2025/07/31/eD/JednostkaMalaStruktury/'
const ETD_NS = 'http://crd.gov.pl/xml/schematy/dziedzinowe/mf/2022/09/13/eD/DefinicjeTypy/'

/** Kod formy prawnej ze słownika MF (TFormaPrawna) dla form z lib/tax-forms.ts. */
export const LEGAL_FORM_CODES: Record<string, string> = {
  spolka_zoo: '17',
  spolka_akcyjna: '16',
  prosta_spolka_akcyjna: 'PA',
  spolka_jawna: '18',
  spolka_partnerska: '15',
  spolka_komandytowa: '20',
  spolka_komandytowo_akcyjna: '21',
  spolka_cywilna: '19',
  jdg: 'OG',
}

export interface EsfIntro {
  /** P_4: zastosowane uproszczenia jednostki małej */
  simplifications: string
  /** P_6A–P_6C: zasady rachunkowości */
  valuation: string
  result: string
  statements: string
  other?: string | null
  /** P_7: średnioroczne zatrudnienie (etaty) */
  employment: number
  /** P_8: badanie przez biegłego rewidenta */
  audited: boolean
  /** P_5: kontynuacja działalności i brak zagrożeń */
  goingConcern: boolean
  threats?: string | null
}

export interface EsfInput {
  subject: { name: string; nip: string; krs?: string | null; legalForm?: string | null }
  address: JpkKrSettings
  from: string
  to: string
  preparedAt: string
  current: Statements
  previous: Statements | null
  /** firma nie działała w poprzednim roku – zera w kolumnie porównawczej są prawidłowe */
  firstYear?: boolean
  intro: EsfIntro
  /** dodatkowe informacje i objaśnienia (mała) albo informacje uzupełniające do bilansu (mikro), co najmniej jedna */
  notes: { title?: string | null; text: string }[]
  /** domyślnie 'mala' */
  unit?: EsfUnit
}

export const DEFAULT_INTRO: EsfIntro = {
  simplifications:
    'Jednostka korzysta z uproszczeń przewidzianych dla jednostek małych: bilans i rachunek zysków i strat w układzie załącznika nr 5 do ustawy o rachunkowości, bez rachunku przepływów pieniężnych i zestawienia zmian w kapitale własnym, informacja dodatkowa w zakresie załącznika nr 5.',
  valuation:
    'Środki trwałe i wartości niematerialne i prawne wycenia się według cen nabycia pomniejszonych o odpisy amortyzacyjne, amortyzacja metodą liniową według stawek podatkowych. Należności i zobowiązania w kwocie wymagającej zapłaty. Środki pieniężne według wartości nominalnej.',
  result: 'Wynik finansowy ustala się w wariancie porównawczym rachunku zysków i strat.',
  statements: 'Sprawozdanie finansowe sporządzono w złotych z dokładnością do grosza, w układzie dla jednostek małych.',
  other: null,
  employment: 0,
  audited: false,
  goingConcern: true,
  threats: null,
}

export const DEFAULT_INTRO_MIKRO: EsfIntro = {
  ...DEFAULT_INTRO,
  simplifications:
    'Jednostka mikro w rozumieniu art. 3 ust. 1a ustawy o rachunkowości korzysta z uproszczeń: bilans i rachunek zysków i strat w układzie załącznika nr 4 do ustawy, bez rachunku przepływów pieniężnych, zestawienia zmian w kapitale własnym i informacji dodatkowej – zamiast niej informacje uzupełniające do bilansu; jednostka nie tworzy rezerw i nie ustala aktywów i rezerw z tytułu odroczonego podatku dochodowego.',
  result: 'Wynik finansowy ustala się w układzie rachunku zysków i strat dla jednostek mikro.',
  statements: 'Sprawozdanie finansowe sporządzono w złotych z dokładnością do grosza, w układzie dla jednostek mikro.',
}

/** Teksty wprowadzenia dla wybranego rodzaju jednostki. */
export const defaultIntro = (unit: EsfUnit): EsfIntro => (unit === 'mikro' ? DEFAULT_INTRO_MIKRO : DEFAULT_INTRO)

const esc = (v: unknown) =>
  String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
const tok = (v: unknown, n: number) => {
  const s = String(v ?? '')
    .replace(/\s+/g, ' ')
    .trim()
  return s.length > n ? s.slice(0, n) : s
}
const txt = (v: unknown) =>
  String(v ?? '')
    .trim()
    .slice(0, 3500) || '-'
/** Tekst dłuższy niż 3500 znaków (limit pola MF) dzielimy na kolejne pozycje, żeby nic nie zginęło. */
export function splitText(v: string, max = 3500): string[] {
  const out: string[] = []
  let rest = v.trim()
  while (rest.length > max) {
    const cut = Math.max(rest.lastIndexOf('\n', max), rest.lastIndexOf(' ', max))
    const at = cut > max / 2 ? cut : max
    out.push(rest.slice(0, at).trim())
    rest = rest.slice(at).trim()
  }
  if (rest) out.push(rest)
  return out
}
const el = (name: string, v: unknown) =>
  v === null || v === undefined || v === '' ? '' : `<${name}>${esc(v)}</${name}>`
const amt = (n: number) => round2(n).toFixed(2)

interface Node {
  name: string
  a: number
  b: number
  children?: Node[]
}
function nodeXml(prefix: string, n: Node): string {
  return `<${prefix}:${n.name}><dtsf:KwotaA>${amt(n.a)}</dtsf:KwotaA><dtsf:KwotaB>${amt(n.b)}</dtsf:KwotaB>${(n.children ?? []).map(c => nodeXml(prefix, c)).join('')}</${prefix}:${n.name}>`
}

/** Bilans w układzie jednostki małej z pozycji BS_POSITIONS. */
export function balanceTree(cur: Statements, prev: Statements | null): { assets: Node; liabilities: Node } {
  const v = (s: Statements | null, k: string) => s?.balance.find(b => b.key === k)?.value ?? 0
  const leaf = (name: string, keys: string[]): Node => ({
    name,
    a: round2(keys.reduce((t, k) => t + v(cur, k), 0)),
    b: round2(keys.reduce((t, k) => t + v(prev, k), 0)),
  })
  const sum = (name: string, children: Node[]): Node => ({
    name,
    a: round2(children.reduce((t, c) => t + c.a, 0)),
    b: round2(children.reduce((t, c) => t + c.b, 0)),
    children,
  })
  const aA = sum('Aktywa_A', [
    leaf('Aktywa_A_I', ['AA.I']),
    leaf('Aktywa_A_II', ['AA.II']),
    leaf('Aktywa_A_III', ['AA.III']),
    leaf('Aktywa_A_IV', ['AA.IV']),
    leaf('Aktywa_A_V', ['AA.V']),
  ])
  const aB = sum('Aktywa_B', [
    leaf('Aktywa_B_I', ['AB.I']),
    leaf('Aktywa_B_II', ['AB.II']),
    leaf('Aktywa_B_III', ['AB.III']),
    leaf('Aktywa_B_IV', ['AB.IV']),
  ])
  const assets = sum('Aktywa', [aA, aB, leaf('Aktywa_C', ['AC']), leaf('Aktywa_D', ['AD'])])
  const pA = sum('Pasywa_A', [
    leaf('Pasywa_A_I', ['PA.I']),
    leaf('Pasywa_A_II', ['PA.II']),
    leaf('Pasywa_A_III', ['PA.III']),
    leaf('Pasywa_A_IV', ['PA.IV']),
    leaf('Pasywa_A_V', ['PA.VI']),
    leaf('Pasywa_A_VI', ['PA.VII']),
    leaf('Pasywa_A_VII', ['PA.VIII']),
  ])
  const pB = sum('Pasywa_B', [
    leaf('Pasywa_B_I', ['PB.I']),
    leaf('Pasywa_B_II', ['PB.II']),
    leaf('Pasywa_B_III', ['PB.III']),
    leaf('Pasywa_B_IV', ['PB.IV']),
  ])
  const liabilities = sum('Pasywa', [pA, pB])
  return { assets, liabilities }
}

/** RZiS w wariancie porównawczym jednostki małej z pozycji PL_POSITIONS. */
export function plTree(cur: Statements, prev: Statements | null): Node[] {
  const v = (s: Statements | null, k: string) => s?.pl.find(p => p.key === k)?.value ?? 0
  const leaf = (name: string, keys: string[]): Node => ({
    name,
    a: round2(keys.reduce((t, k) => t + v(cur, k), 0)),
    b: round2(keys.reduce((t, k) => t + v(prev, k), 0)),
  })
  const sum = (name: string, children: Node[], shown = children): Node => ({
    name,
    a: round2(children.reduce((t, c) => t + c.a, 0)),
    b: round2(children.reduce((t, c) => t + c.b, 0)),
    children: shown,
  })
  const calc = (name: string, f: (get: (n: Node) => number) => number, nodes: 'a' | 'b'): number =>
    round2(f(n => n[nodes]))
  const A = sum('A', [leaf('A_I', ['A.I', 'A.IV']), leaf('A_II', ['A.II']), leaf('A_III', ['A.III'])])
  const bvi1 = leaf('B_VI_1', ['B.VIII'])
  const B = sum('B', [
    leaf('B_I', ['B.I']),
    leaf('B_II', ['B.II']),
    leaf('B_III', ['B.III']),
    leaf('B_IV', ['B.V']),
    { ...leaf('B_V', ['B.VI']), children: [leaf('B_V_1', [])] },
    { ...leaf('B_VI', ['B.IV', 'B.VII', 'B.VIII']), children: [bvi1] },
  ])
  const C: Node = { name: 'C', a: round2(A.a - B.a), b: round2(A.b - B.b) }
  const D: Node = { ...leaf('D', ['D']), children: [leaf('D_1', [])] }
  const E: Node = { ...leaf('E', ['E']), children: [leaf('E_1', [])] }
  const F: Node = leaf('F', ['G'])
  const G: Node = leaf('G', ['H'])
  const H: Node = {
    name: 'H',
    a: calc('H', g => g(C) + g(D) - g(E) + g(F) - g(G), 'a'),
    b: calc('H', g => g(C) + g(D) - g(E) + g(F) - g(G), 'b'),
  }
  const I: Node = leaf('I', ['L'])
  const J: Node = { name: 'J', a: round2(H.a - I.a), b: round2(H.b - I.b) }
  return [A, B, C, D, E, F, G, H, I, J]
}

/**
 * Bilans jednostki mikro (zał. 4 UoR) z pozycji BS_POSITIONS. Pozycje „w tym”, których księgi nie rozróżniają
 * (np. kredyty i pożyczki), są pomijane – w strukturze MF są opcjonalne.
 */
export function microBalanceTree(cur: Statements, prev: Statements | null): { assets: Node; liabilities: Node } {
  const v = (s: Statements | null, k: string) => s?.balance.find(b => b.key === k)?.value ?? 0
  const leaf = (name: string, keys: string[]): Node => ({
    name,
    a: round2(keys.reduce((t, k) => t + v(cur, k), 0)),
    b: round2(keys.reduce((t, k) => t + v(prev, k), 0)),
  })
  const withChildren = (n: Node, children: Node[]): Node => ({ ...n, children })
  const aA = leaf('Aktywa_A', ['AA.I', 'AA.II', 'AA.III', 'AA.IV', 'AA.V'])
  const aB = withChildren(leaf('Aktywa_B', ['AB.I', 'AB.II', 'AB.III', 'AB.IV']), [
    leaf('Aktywa_B_1', ['AB.I']),
    leaf('Aktywa_B_2', ['AB.II']),
  ])
  const aC = leaf('Aktywa_C', ['AC'])
  const aD = leaf('Aktywa_D', ['AD'])
  const assets: Node = {
    name: 'Aktywa',
    a: round2(aA.a + aB.a + aC.a + aD.a),
    b: round2(aA.b + aB.b + aC.b + aD.b),
    children: [aA, aB, aC, aD],
  }
  const pA = withChildren(leaf('Pasywa_A', ['PA.I', 'PA.II', 'PA.III', 'PA.IV', 'PA.VI', 'PA.VII', 'PA.VIII']), [
    leaf('Pasywa_A_1', ['PA.I']),
  ])
  const pB = withChildren(leaf('Pasywa_B', ['PB.I', 'PB.II', 'PB.III', 'PB.IV']), [leaf('Pasywa_B_1', ['PB.I'])])
  const liabilities: Node = { name: 'Pasywa', a: round2(pA.a + pB.a), b: round2(pA.b + pB.b), children: [pA, pB] }
  return { assets, liabilities }
}

/** RZiS jednostki mikro (zał. 4 UoR): A przychody, B koszty, C pozostałe przychody i zyski, D pozostałe koszty i straty. */
export function microPlTree(cur: Statements, prev: Statements | null): Node[] {
  const v = (s: Statements | null, k: string) => s?.pl.find(p => p.key === k)?.value ?? 0
  const leaf = (name: string, keys: string[]): Node => ({
    name,
    a: round2(keys.reduce((t, k) => t + v(cur, k), 0)),
    b: round2(keys.reduce((t, k) => t + v(prev, k), 0)),
  })
  const sum = (name: string, children: Node[]): Node => ({
    name,
    a: round2(children.reduce((t, c) => t + c.a, 0)),
    b: round2(children.reduce((t, c) => t + c.b, 0)),
    children,
  })
  const A = leaf('A', ['A.I', 'A.II', 'A.III', 'A.IV'])
  const B = sum('B', [
    leaf('B_I', ['B.I']),
    leaf('B_II', ['B.II']),
    leaf('B_III', ['B.V', 'B.VI']),
    leaf('B_IV', ['B.III', 'B.IV', 'B.VII', 'B.VIII']),
  ])
  const C = leaf('C', ['D', 'G'])
  const D = leaf('D', ['E', 'H'])
  const E = leaf('E', ['L'])
  const F: Node = {
    name: 'F',
    a: round2(A.a - B.a + C.a - D.a - E.a),
    b: round2(A.b - B.b + C.b - D.b - E.b),
  }
  return [A, B, C, D, E, F]
}

export function missingEsf(input: Pick<EsfInput, 'subject' | 'address'>): string[] {
  const out: string[] = []
  if (!/^[1-9]((\d[1-9])|([1-9]\d))\d{7}$/.test(String(input.subject.nip ?? '').replace(/\D/g, '')))
    out.push('NIP firmy')
  if (!tok(input.subject.name, 240)) out.push('nazwa firmy')
  if (!LEGAL_FORM_CODES[input.subject.legalForm ?? '']) out.push('forma prawna firmy (w danych firmy)')
  const a = input.address
  for (const [k, l] of [
    ['voivodeship', 'województwo'],
    ['county', 'powiat'],
    ['commune', 'gmina'],
    ['house_no', 'numer domu'],
    ['city', 'miejscowość'],
    ['postal_code', 'kod pocztowy'],
  ] as const)
    if (!tok(a?.[k], 56)) out.push(l)
  return out
}

export function buildESprawozdanie(input: EsfInput): { xml: string; warnings: string[] } {
  const { subject, address: a, intro } = input
  const warnings: string[] = []
  const mikro = input.unit === 'mikro'
  const bs = mikro ? microBalanceTree(input.current, input.previous) : balanceTree(input.current, input.previous)
  const pl = mikro ? microPlTree(input.current, input.previous) : plTree(input.current, input.previous)
  if (Math.abs(bs.assets.a - bs.liabilities.a) >= 0.01)
    warnings.push(`Bilans się nie bilansuje: aktywa ${amt(bs.assets.a)}, pasywa ${amt(bs.liabilities.a)}.`)
  if (input.previous && Math.abs(bs.assets.b - bs.liabilities.b) >= 0.01)
    warnings.push(
      `Bilans roku poprzedniego się nie bilansuje: aktywa ${amt(bs.assets.b)}, pasywa ${amt(bs.liabilities.b)}.`,
    )
  if (!input.previous && !input.firstYear)
    warnings.push(
      'Brak danych roku poprzedniego: kolumna „rok poprzedni” ma zera. Wpisz je w karcie „Dane za rok poprzedni” albo zaznacz, że firma wtedy nie działała.',
    )
  if (input.current.unmapped.length)
    warnings.push(`Konta bez pozycji sprawozdania: ${input.current.unmapped.join(', ')}.`)
  const krs = String(subject.krs ?? '').replace(/\D/g, '')
  if (!krs && ['17', '16', 'PA', '18', '15', '20', '21'].includes(LEGAL_FORM_CODES[subject.legalForm ?? ''] ?? ''))
    warnings.push('Brak numeru KRS (P_1D) – dla spółki wpisanej do KRS jest obowiązkowy.')
  const notes = input.notes.filter(n => n.text.trim())
  if (!notes.length)
    warnings.push(mikro ? 'Brak informacji uzupełniających do bilansu.' : 'Brak dodatkowych informacji i objaśnień.')

  const adres =
    '<dtsf:AdresPol>' +
    '<dtsf:KodKraju>PL</dtsf:KodKraju>' +
    el('dtsf:Wojewodztwo', tok(a.voivodeship, 36)) +
    el('dtsf:Powiat', tok(a.county, 36)) +
    el('dtsf:Gmina', tok(a.commune, 36)) +
    el('dtsf:Ulica', tok(a.street, 65)) +
    el('dtsf:NrDomu', tok(a.house_no, 9)) +
    el('dtsf:NrLokalu', tok(a.flat_no, 10)) +
    el('dtsf:Miejscowosc', tok(a.city, 56)) +
    el('dtsf:KodPocztowy', tok(a.postal_code, 8)) +
    '</dtsf:AdresPol>'

  const introTag = mikro ? 'InformacjeOgolneJednostkaMikro' : 'WprowadzenieDoSprawozdaniaFinansowegoJednostkaMala'
  const intrXml =
    `<${introTag}>` +
    '<P_1>' +
    `<P_1A><dtsf:NazwaFirmy>${esc(tok(subject.name, 240))}</dtsf:NazwaFirmy><dtsf:Siedziba>${adres}</dtsf:Siedziba></P_1A>` +
    `<P_1B><FormaPrawna>${LEGAL_FORM_CODES[subject.legalForm ?? ''] ?? '17'}</FormaPrawna></P_1B>` +
    el('P_1C', String(subject.nip).replace(/\D/g, '')) +
    (/^\d{10}$/.test(krs) ? el('P_1D', krs) : '') +
    '</P_1>' +
    `<P_3><dtsf:DataOd>${input.from}</dtsf:DataOd><dtsf:DataDo>${input.to}</dtsf:DataDo></P_3>` +
    el('P_4', txt(intro.simplifications)) +
    `<P_5><P_5A>${intro.goingConcern ? 1 : 2}</P_5A><P_5B>${intro.threats ? 2 : 1}</P_5B>${intro.threats ? el('P_5C', txt(intro.threats)) : ''}</P_5>` +
    '<P_6>' +
    el('P_6A', txt(intro.valuation)) +
    el('P_6B', txt(intro.result)) +
    el('P_6C', txt(intro.statements)) +
    (intro.other ? el('P_6D', txt(intro.other)) : '') +
    '</P_6>' +
    el('P_7', amt(Math.max(0, intro.employment || 0))) +
    el('P_8', intro.audited ? 1 : 2) +
    `</${introTag}>`

  const notesXml = (wrap: string, item: string) =>
    `<${wrap}>` +
    (notes.length ? notes : [{ title: null, text: '-' }])
      .flatMap(n => splitText((n.title ? n.title + ': ' : '') + n.text))
      .map(t => `<${item}><dtsf:Opis>${esc(t)}</dtsf:Opis></${item}>`)
      .join('') +
    `</${wrap}>`
  const naglowek = (p: string, kod: string, nazwa: string) =>
    '<Naglowek>' +
    `<dtsf:OkresOd>${input.from}</dtsf:OkresOd><dtsf:OkresDo>${input.to}</dtsf:OkresDo><dtsf:DataSporzadzenia>${input.preparedAt}</dtsf:DataSporzadzenia>` +
    `<${p}:KodSprawozdania kodSystemowy="${kod}" wersjaSchemy="1-0E">${nazwa}</${p}:KodSprawozdania>` +
    `<${p}:WariantSprawozdania>2</${p}:WariantSprawozdania>` +
    '</Naglowek>'

  const body = mikro
    ? '<JednostkaMikro>' +
      naglowek('jmi', 'SFJMIZ (2)', 'SprFinJednostkaMikroWZlotych') +
      intrXml +
      `<BilansJednostkaMikro>${nodeXml('jmi', bs.assets)}${nodeXml('jmi', bs.liabilities)}</BilansJednostkaMikro>` +
      `<RZiSJednostkaMikro>${pl.map(n => nodeXml('jmi', n)).join('')}</RZiSJednostkaMikro>` +
      notesXml('InformacjeUzupelniajaceDoBilansuJednostkaMikro', 'InformacjeUzupelniajaceDoBilansu') +
      '</JednostkaMikro>'
    : '<JednostkaMala>' +
      naglowek('jma', 'SFJMAZ (2)', 'SprFinJednostkaMalaWZlotych') +
      intrXml +
      `<BilansJednostkaMala>${nodeXml('jma', bs.assets)}${nodeXml('jma', bs.liabilities)}</BilansJednostkaMala>` +
      `<RZiSJednostkaMala><jma:RZiSPor>${pl.map(n => nodeXml('jma', n)).join('')}</jma:RZiSPor></RZiSJednostkaMala>` +
      notesXml('DodatkoweInformacjeIObjasnieniaJednostkaMala', 'DodatkoweInformacjeIObjasnienia') +
      '</JednostkaMala>'

  const ns = mikro
    ? `xmlns="${ESF_MIKRO_NS}" xmlns:str="${STR_NS}" xmlns:dtsf="${DTSF_NS}" xmlns:jmi="${JMI_NS}" xmlns:etd="${ETD_NS}"`
    : `xmlns="${ESF_NS}" xmlns:str="${STR_NS}" xmlns:dtsf="${DTSF_NS}" xmlns:jma="${JMA_NS}" xmlns:etd="${ETD_NS}"`
  const xml =
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    `<Dokument ${ns}>` +
    '<OpisDokumentu/>' +
    '<DaneDokumentu/>' +
    '<TrescDokumentu format="text/xml" kodowanie="XML">' +
    body +
    '</TrescDokumentu>' +
    '</Dokument>'
  return { xml, warnings }
}
