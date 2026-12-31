/**
 * Odczyt pliku KEDU (XML ZUS) do czytelnego podglądu „jak w Płatniku”: deklaracja DRA blok po bloku, raport RCA
 * z listą osób i składkami, raport RSA ze świadczeniami i przerwami, zgłoszenia (ZUA, ZZA, ZWUA) i inne dokumenty.
 * Działa dla plików z MiSK i z innych programów (Płatnik, programy kadrowo-płacowe), także w kodowaniu windows-1250.
 * Czyste funkcje, bez bazy (testy: tests/zus-kedu-read.test.ts). Używane w przeglądarce (okno „Plik KEDU”, ekran
 * „Otwórz plik KEDU”) – plik nie jest nigdzie wysyłany.
 *
 * Opisy pól wg wzorów ZUS DRA, RCA, RSA (2026) i poradników ZUS – tylko pola, których znaczenie jest pewne. Pozostałe
 * pola pokazujemy z numerem z formularza (np. „pole IV.10”), żeby nic z pliku nie zginęło.
 */

import { XMLParser } from 'fast-xml-parser'
import { APP_LOCALE } from '@/lib/country'
import { round2 } from '@/lib/utils'
import { RSA_CODES } from '@/lib/hr/sickness'

type Node = { [k: string]: unknown }

export interface KeduField {
  /** numer pola jak na formularzu, np. „IV.37” albo „III.B.04” */
  no: string
  label: string
  value: string
  /** kwota (gdy pole jest kwotą) */
  amount?: number
}

export interface KeduSection {
  block: string
  title: string
  fields: KeduField[]
}

export interface KeduPersonRow {
  name: string
  id: string
  titleCode: string
  /** RCA: podstawa emerytalna i rentowa, składki społeczne razem, podstawa zdrowotnej, zdrowotna, PPK płatnika */
  pensionBase?: number
  social?: number
  insured?: number
  payer?: number
  healthBase?: number
  health?: number
  /** RSA: kod świadczenia lub przerwy, okres, dni, kwota */
  code?: string
  codeLabel?: string
  from?: string
  to?: string
  days?: number
  amount?: number
  /** wszystkie pola bloku osoby (szczegóły po kliknięciu) */
  fields: KeduField[]
}

export interface KeduDoc {
  /** DRA, RCA, RSA, ZUA, ZZA, ZWUA, IWA… (nazwa elementu bez „ZUS”) */
  type: string
  title: string
  /** okres YYYY-MM (deklaracje i raporty miesięczne) */
  period: string | null
  /** numer deklaracji / raportu za okres (01 = pierwsza, kolejne = korekty) */
  number: string | null
  payer: { nip: string | null; regon: string | null; pesel: string | null; name: string | null; person: string | null }
  sections: KeduSection[]
  persons: KeduPersonRow[]
  filledOn: string | null
}

export interface KeduCheck {
  ok: boolean
  text: string
}

export interface KeduFile {
  program: string | null
  documents: KeduDoc[]
  checks: KeduCheck[]
  /** suma „Kwota do zapłaty” ze wszystkich DRA w pliku */
  toPay: number | null
}

const DOC_TITLES: Record<string, string> = {
  DRA: 'ZUS DRA – deklaracja rozliczeniowa',
  RCA: 'ZUS RCA – raport miesięczny o należnych składkach',
  RSA: 'ZUS RSA – raport o wypłaconych świadczeniach i przerwach',
  ZUA: 'ZUS ZUA – zgłoszenie do ubezpieczeń',
  ZZA: 'ZUS ZZA – zgłoszenie do ubezpieczenia zdrowotnego',
  ZWUA: 'ZUS ZWUA – wyrejestrowanie z ubezpieczeń',
  ZIUA: 'ZUS ZIUA – zmiana danych osoby ubezpieczonej',
  ZCNA: 'ZUS ZCNA – zgłoszenie członków rodziny',
  ZAA: 'ZUS ZAA – zgłoszenie adresowe płatnika',
  ZPA: 'ZUS ZPA – zgłoszenie płatnika (osoba prawna)',
  ZFA: 'ZUS ZFA – zgłoszenie płatnika (osoba fizyczna)',
  ZIPA: 'ZUS ZIPA – zgłoszenie danych identyfikacyjnych płatnika',
  ZBA: 'ZUS ZBA – zgłoszenie rachunku bankowego płatnika',
  IWA: 'ZUS IWA – informacja do ustalenia stopy wypadkowej',
  RPA: 'ZUS RPA – raport miesięczny o przychodach',
  RIA: 'ZUS RIA – raport informacyjny',
  OSW: 'ZUS OSW – oświadczenie płatnika',
  DRA2: 'ZUS DRA cz. II',
  RCA2: 'ZUS RCA cz. II',
}

const BLOCK_TITLES: Record<string, Record<string, string>> = {
  RCA: { I: 'I. Dane organizacyjne', IV: 'IV. Oświadczenie płatnika' },
  RSA: { I: 'I. Dane organizacyjne', XI: 'XI. Oświadczenie płatnika' },
  DRA: {
    I: 'I. Dane organizacyjne',
    II: 'II. Dane identyfikacyjne płatnika',
    III: 'III. Informacja o liczbie ubezpieczonych i stopie wypadkowej',
    IV: 'IV. Składki na ubezpieczenia społeczne',
    V: 'V. Świadczenia do potrącenia',
    VI: 'VI. Składka na ubezpieczenie zdrowotne',
    VII: 'VII. Fundusz Pracy i Fundusz Solidarnościowy, FGŚP',
    VIII: 'VIII. Fundusz Emerytur Pomostowych',
    IX: 'IX. Kwota do zapłaty',
    X: 'X. Podstawy i kod tytułu (płatnik składek wyłącznie za siebie)',
    XI: 'XI. Składka zdrowotna przedsiębiorcy (forma opodatkowania)',
    XII: 'XII. Informacje dodatkowe',
    XIII: 'XIII. Oświadczenie płatnika',
  },
}

/** Opisy pól, których znaczenie jest pewne (klucz: TYP:ścieżka bez „p”). */
const FIELD_LABELS: Record<string, string> = {
  'I.1': 'Termin opłacania składek (kod)',
  'I.2.1': 'Numer deklaracji / raportu',
  'I.2.2': 'Okres (miesiąc i rok)',
  'II.1': 'NIP',
  'II.2': 'REGON',
  'II.3': 'PESEL',
  'II.6': 'Nazwa skrócona',
  'II.7': 'Nazwisko',
  'II.8': 'Imię',
  'II.9': 'Data urodzenia',
  'DRA:III.1': 'Liczba ubezpieczonych',
  'DRA:III.3': 'Stopa procentowa składki wypadkowej',
  'DRA:IV.1': 'Emerytalne – razem',
  'DRA:IV.2': 'Rentowe – razem',
  'DRA:IV.3': 'Emerytalne i rentowe – razem',
  'DRA:IV.4': 'Emerytalne – finansowane przez ubezpieczonych',
  'DRA:IV.5': 'Rentowe – finansowane przez ubezpieczonych',
  'DRA:IV.6': 'Emerytalne i rentowe – ubezpieczeni',
  'DRA:IV.7': 'Emerytalne – finansowane przez płatnika',
  'DRA:IV.8': 'Rentowe – finansowane przez płatnika',
  'DRA:IV.9': 'Emerytalne i rentowe – płatnik',
  'DRA:IV.19': 'Chorobowe – razem',
  'DRA:IV.20': 'Wypadkowe – razem',
  'DRA:IV.21': 'Chorobowe i wypadkowe – razem',
  'DRA:IV.22': 'Chorobowe – finansowane przez ubezpieczonych',
  'DRA:IV.23': 'Wypadkowe – finansowane przez ubezpieczonych',
  'DRA:IV.24': 'Chorobowe i wypadkowe – ubezpieczeni',
  'DRA:IV.26': 'Wypadkowe – finansowane przez płatnika',
  'DRA:IV.27': 'Chorobowe i wypadkowe – płatnik',
  'DRA:IV.37': 'Kwota należnych składek na ubezpieczenia społeczne',
  'DRA:V.1': 'Zasiłki z ubezpieczenia chorobowego',
  'DRA:V.3': 'Zasiłki z ubezpieczenia wypadkowego',
  'DRA:V.5': 'Razem do potrącenia',
  'DRA:VI.2': 'Składka zdrowotna – finansowana przez ubezpieczonych',
  'DRA:VI.5': 'Składka zdrowotna do przekazania',
  'DRA:VI.7': 'Składka zdrowotna do zapłaty',
  'DRA:VII.1': 'Fundusz Pracy i Fundusz Solidarnościowy',
  'DRA:VII.2': 'Fundusz Gwarantowanych Świadczeń Pracowniczych',
  'DRA:VII.3': 'Razem FP, FS i FGŚP',
  'DRA:IX.2': 'Kwota do zapłaty',
  'DRA:X.1.1': 'Kod tytułu ubezpieczenia',
  'DRA:X.1.2': 'Prawo do emerytury lub renty',
  'DRA:X.1.3': 'Stopień niepełnosprawności',
  'DRA:X.2': 'Podstawa składek emerytalnej i rentowych',
  'DRA:X.3': 'Podstawa składki chorobowej',
  'DRA:X.4': 'Podstawa składki wypadkowej',
  'DRA:X.5': 'Podstawa składki zdrowotnej',
  'DRA:XI.1': 'Skala podatkowa',
  'DRA:XI.2': 'Dochód (skala)',
  'DRA:XI.3': 'Podstawa składki zdrowotnej (skala)',
  'DRA:XI.4': 'Składka zdrowotna (skala)',
  'DRA:XI.5': 'Podatek liniowy',
  'DRA:XI.6': 'Dochód (liniowy)',
  'DRA:XI.7': 'Podstawa składki zdrowotnej (liniowy)',
  'DRA:XI.8': 'Składka zdrowotna (liniowy)',
  'DRA:XI.12': 'Ryczałt od przychodów ewidencjonowanych',
  'DRA:XI.13': 'Przychód od początku roku (ryczałt)',
  'DRA:XI.16': 'Podstawa składki zdrowotnej (ryczałt)',
  'DRA:XI.17': 'Składka zdrowotna (ryczałt)',
  'DRA:XIII.1': 'Data wypełnienia',
  'RCA:IV.1': 'Data wypełnienia',
  'RSA:XI.1': 'Data wypełnienia',
  'PERSON:A.1': 'Nazwisko',
  'PERSON:A.2': 'Imię',
  'PERSON:A.3': 'Typ identyfikatora (P = PESEL, 1 = dowód, 2 = paszport)',
  'PERSON:A.4': 'Identyfikator',
  'RCA:B.1.1': 'Kod tytułu ubezpieczenia',
  'RCA:B.1.2': 'Prawo do emerytury lub renty',
  'RCA:B.1.3': 'Stopień niepełnosprawności',
  'RCA:B.3.1': 'Wymiar czasu pracy – licznik',
  'RCA:B.3.2': 'Wymiar czasu pracy – mianownik',
  'RCA:B.4': 'Podstawa składek emerytalnej i rentowych',
  'RCA:B.5': 'Podstawa składki chorobowej',
  'RCA:B.6': 'Podstawa składki wypadkowej',
  'RCA:B.7': 'Emerytalna – ubezpieczony',
  'RCA:B.8': 'Rentowa – ubezpieczony',
  'RCA:B.9': 'Chorobowa – ubezpieczony',
  'RCA:B.10': 'Wypadkowa – ubezpieczony',
  'RCA:B.11': 'Emerytalna – płatnik',
  'RCA:B.12': 'Rentowa – płatnik',
  'RCA:B.14': 'Wypadkowa – płatnik',
  'RCA:B.28': 'Wpłata do PPK finansowana przez płatnika',
  'RCA:B.29': 'Kwota należnych składek na ubezpieczenia społeczne',
  'RCA:C.1': 'Podstawa składki zdrowotnej',
  'RCA:C.4': 'Składka zdrowotna',
  'RSA:B.1.1': 'Kod tytułu ubezpieczenia',
  'RSA:B.1.2': 'Prawo do emerytury lub renty',
  'RSA:B.1.3': 'Stopień niepełnosprawności',
  'RSA:B.2': 'Kod świadczenia lub przerwy',
  'RSA:B.3': 'Okres od',
  'RSA:B.4': 'Okres do',
  'RSA:B.5': 'Liczba dni zasiłkowych',
  'RSA:B.6': 'Kwota świadczenia',
}

const AMOUNT_RE = /^-?\d+\.\d{2}$/
const asNum = (v: string | null | undefined) => (v && AMOUNT_RE.test(v) ? Number(v) : undefined)
const r2 = round2

/** Tekst pliku z bajtów: UTF-8 albo kodowanie z nagłówka XML (Płatnik zapisuje windows-1250 / ISO-8859-2). */
export function decodeKedu(bytes: Uint8Array): string {
  const head = new TextDecoder('ascii').decode(bytes.slice(0, 200))
  const enc = /encoding\s*=\s*["']([^"']+)["']/i.exec(head)?.[1]?.toLowerCase()
  if (enc && !['utf-8', 'utf8'].includes(enc)) {
    try {
      return new TextDecoder(enc).decode(bytes)
    } catch {
      /* nieznane kodowanie – próbujemy UTF-8 */
    }
  }
  return new TextDecoder('utf-8').decode(bytes)
}

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@',
  removeNSPrefix: true,
  parseTagValue: false,
  parseAttributeValue: false,
  trimValues: true,
  processEntities: true,
  isArray: (name, path) => /^ZUS/.test(name) || (name === 'III' && /ZUS(RCA|RSA)\.III$/.test(String(path))),
})

const text = (v: unknown): string | null => {
  if (v === null || v === undefined) return null
  if (typeof v === 'string' || typeof v === 'number') return String(v).trim() || null
  if (typeof v === 'object' && '#text' in (v as Node)) return text((v as Node)['#text'])
  return null
}
const child = (n: unknown, k: string): unknown => (n && typeof n === 'object' ? (n as Node)[k] : undefined)
const pnum = (k: string) => (/^p(\d+)$/.exec(k)?.[1] ? String(Number(/^p(\d+)$/.exec(k)![1])) : k)
const pad = (k: string) => (/^\d+$/.test(k) ? k.padStart(2, '0') : k)

/** Spłaszcza blok do listy pól: ścieżka bez „p” (np. „2.1”) i wartość. */
function flatten(n: unknown, prefix = ''): { path: string; value: string }[] {
  if (!n || typeof n !== 'object') {
    const t = text(n)
    return t !== null && prefix ? [{ path: prefix, value: t }] : []
  }
  const out: { path: string; value: string }[] = []
  for (const [k, v] of Object.entries(n as Node)) {
    if (k.startsWith('@') || k === '#text') continue
    const p = prefix ? `${prefix}.${pnum(k)}` : pnum(k)
    if (Array.isArray(v)) v.forEach(x => out.push(...flatten(x, p)))
    else out.push(...flatten(v, p))
  }
  return out
}

function fieldsOf(type: string, block: string, node: unknown, kind?: 'PERSON'): KeduField[] {
  return flatten(node).map(({ path, value }) => {
    const label =
      (kind && FIELD_LABELS[`${type}:${block}.${path}`]) ||
      (kind && FIELD_LABELS[`PERSON:${block}.${path}`]) ||
      (!kind && (FIELD_LABELS[`${type}:${block}.${path}`] || FIELD_LABELS[`${block}.${path}`])) ||
      'pole'
    const no = kind
      ? `III.${block}.${path.split('.').map(pad).join('.')}`
      : `${block}.${path.split('.').map(pad).join('.')}`
    // stopa wypadkowa to procent, nie kwota
    if (!kind && type === 'DRA' && block === 'III' && path === '3')
      return { no, label, value: `${value.replace('.', ',')}%` }
    return { no, label, value, amount: asNum(value) }
  })
}

const get = (fields: KeduField[], no: string) => fields.find(f => f.no === no)
const amountOf = (fields: KeduField[], no: string) => get(fields, no)?.amount ?? 0

function readPersons(type: string, doc: Node): KeduPersonRow[] {
  const blocks = (doc.III as unknown[] | undefined) ?? []
  return blocks.map(b => {
    const fields: KeduField[] = []
    for (const part of ['A', 'B', 'C', 'D', 'E', 'F']) {
      const n = child(b, part)
      if (n !== undefined) fields.push(...fieldsOf(type, part, n, 'PERSON'))
    }
    const v = (no: string) => get(fields, no)?.value ?? ''
    const a = (no: string) => get(fields, no)?.amount
    const name = `${v('III.A.01')} ${v('III.A.02')}`.trim()
    const idType = v('III.A.03')
    const id = idType && idType !== 'P' ? `${idType === '1' ? 'dowód' : 'paszport'} ${v('III.A.04')}` : v('III.A.04')
    const titleCode = [v('III.B.01.01'), v('III.B.01.02'), v('III.B.01.03')].filter(Boolean).join(' ')
    if (type === 'RSA') {
      const code = v('III.B.02')
      return {
        name,
        id,
        titleCode,
        code,
        codeLabel: RSA_CODES[code] ?? undefined,
        from: v('III.B.03') || undefined,
        to: v('III.B.04') || undefined,
        days: v('III.B.05') ? Number(v('III.B.05')) : undefined,
        amount: a('III.B.06'),
        fields,
      }
    }
    const sum = (from: number, to: number, skip: number[] = []) =>
      r2(
        Array.from({ length: to - from + 1 }, (_, i) => from + i)
          .filter(i => !skip.includes(i))
          .reduce((s, i) => s + (a(`III.B.${pad(String(i))}`) ?? 0), 0),
      )
    return {
      name,
      id,
      titleCode,
      pensionBase: a('III.B.04'),
      social: a('III.B.29'),
      insured: sum(7, 10),
      payer: sum(11, 14),
      healthBase: a('III.C.01'),
      health: a('III.C.04'),
      fields,
    }
  })
}

function readDoc(type: string, doc: Node): KeduDoc {
  const sections: KeduSection[] = []
  let period: string | null = null
  let number: string | null = null
  let filledOn: string | null = null
  const payerNode = child(doc, 'II')
  for (const [block, node] of Object.entries(doc)) {
    if (block.startsWith('@') || (block === 'III' && (type === 'RCA' || type === 'RSA'))) continue
    const fields = fieldsOf(type, block, node)
    if (!fields.length) continue
    sections.push({ block, title: BLOCK_TITLES[type]?.[block] ?? `Blok ${block}`, fields })
  }
  // okres i numer: DRA – blok I p2 (p1 numer, p2 okres); raporty – blok I p1
  const I = sections.find(s => s.block === 'I')?.fields ?? []
  for (const f of I) {
    if (/^\d{4}-\d{2}$/.test(f.value)) period = f.value
    else if (/^\d{2}$/.test(f.value) && f.no !== 'I.01') number = f.value
  }
  if (type === 'DRA') {
    const t = get(I, 'I.01')
    if (t) t.value = `${t.value}${t.value === '3' ? ' (do 15. dnia)' : t.value === '6' ? ' (do 20. dnia)' : ''}`
  } else {
    for (const f of I) {
      if (f.no === 'I.01.01') f.label = 'Numer raportu'
      if (f.no === 'I.01.02') f.label = 'Okres (miesiąc i rok)'
      if (f.no === 'I.01' && f.value === '1' && /^Z/.test(type)) f.label = 'Zgłoszenie'
    }
  }
  const last = sections[sections.length - 1]
  const lastDate = last?.fields.find(f => /^\d{4}-\d{2}-\d{2}$/.test(f.value))
  if (lastDate) {
    filledOn = lastDate.value
    if (lastDate.label === 'pole') lastDate.label = 'Data wypełnienia'
  }
  const pv = (k: string) => text(child(payerNode, k))
  const person = [pv('p7'), pv('p8')].filter(Boolean).join(' ') || null
  return {
    type,
    title: DOC_TITLES[type] ?? `ZUS ${type}`,
    period,
    number,
    payer: { nip: pv('p1'), regon: pv('p2'), pesel: pv('p3'), name: pv('p6') ?? person, person },
    sections,
    persons: type === 'RCA' || type === 'RSA' ? readPersons(type, doc) : [],
    filledOn,
  }
}

const fmt = (n: number) => n.toLocaleString(APP_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })

/** Kontrola sum jak w Płatniku: DRA z RCA i kwota do zapłaty. */
function checks(docs: KeduDoc[]): KeduCheck[] {
  const out: KeduCheck[] = []
  for (const dra of docs.filter(d => d.type === 'DRA')) {
    const f = dra.sections.flatMap(s => s.fields)
    const social = amountOf(f, 'IV.37')
    const health = amountOf(f, 'VI.07')
    const funds = amountOf(f, 'VII.03')
    const deduct = amountOf(f, 'V.05')
    const toPay = amountOf(f, 'IX.02')
    const hasVIII = f.some(x => x.no.startsWith('VIII.') && (x.amount ?? 0) > 0)
    const expected = r2(social + health + funds - deduct)
    if (!hasVIII)
      out.push(
        Math.abs(expected - toPay) < 0.005
          ? {
              ok: true,
              text: `DRA za ${dra.period ?? '?'}: kwota do zapłaty ${fmt(toPay)} zł = społeczne + zdrowotna + fundusze${deduct ? ' − świadczenia' : ''}.`,
            }
          : {
              ok: false,
              text: `DRA za ${dra.period ?? '?'}: kwota do zapłaty ${fmt(toPay)} zł, a suma bloków IV, VI i VII${deduct ? ' minus V' : ''} daje ${fmt(expected)} zł – sprawdź deklarację.`,
            },
      )
    const rca = docs.filter(d => d.type === 'RCA' && d.period === dra.period && d.payer.nip === dra.payer.nip)
    if (rca.length) {
      const persons = rca.flatMap(d => d.persons)
      const rSocial = r2(persons.reduce((s, p) => s + (p.social ?? 0), 0))
      const rHealth = r2(persons.reduce((s, p) => s + (p.health ?? 0), 0))
      out.push(
        Math.abs(rSocial - social) < 0.005
          ? { ok: true, text: `Składki społeczne z RCA (${persons.length} os.) = DRA blok IV: ${fmt(social)} zł.` }
          : {
              ok: false,
              text: `Składki społeczne: suma z RCA ${fmt(rSocial)} zł, w DRA (pole IV.37) ${fmt(social)} zł – różnica ${fmt(r2(rSocial - social))} zł.`,
            },
      )
      const dHealth = amountOf(f, 'VI.05') || health
      out.push(
        Math.abs(rHealth - dHealth) < 0.005
          ? { ok: true, text: `Składka zdrowotna z RCA = DRA blok VI: ${fmt(dHealth)} zł.` }
          : {
              ok: false,
              text: `Składka zdrowotna: suma z RCA ${fmt(rHealth)} zł, w DRA (blok VI) ${fmt(dHealth)} zł – sprawdź (różnica bywa przy potrąceniach).`,
            },
      )
      const count = Number(f.find(x => x.no === 'III.01')?.value ?? NaN)
      const people = new Set(persons.map(p => p.id)).size
      if (Number.isFinite(count) && count !== people)
        out.push({
          ok: false,
          text: `Liczba ubezpieczonych w DRA (pole III.01) to ${count}, a w RCA jest ${people} różnych osób.`,
        })
    } else if (f.some(x => x.no === 'III.01' && Number(x.value) > 1)) {
      out.push({
        ok: false,
        text: `DRA za ${dra.period ?? '?'} ma kilku ubezpieczonych, ale w pliku nie ma raportu RCA.`,
      })
    }
  }
  return out
}

/** Odczyt pliku KEDU. Rzuca błąd z opisem po polsku, gdy to nie jest plik KEDU. */
export function parseKedu(xml: string): KeduFile {
  let root: Node
  try {
    root = parser.parse(xml.replace(/^\uFEFF/, '')) as Node
  } catch {
    throw new Error('To nie jest poprawny plik XML.')
  }
  const kedu = (root.KEDU ?? root.ZestawDP ?? root) as Node
  if (!kedu || typeof kedu !== 'object') throw new Error('To nie jest plik KEDU z ZUS.')
  const program = child(child(kedu, 'naglowek.KEDU'), 'program')
  const programText = program
    ? [text(child(program, 'producent')), text(child(program, 'symbol')), text(child(program, 'wersja'))]
        .filter(Boolean)
        .join(' · ')
    : null
  const documents: KeduDoc[] = []
  const collect = (n: Node) => {
    for (const [k, v] of Object.entries(n)) {
      const m = /^ZUS([A-Z0-9]+)$/.exec(k)
      if (m) for (const d of (Array.isArray(v) ? v : [v]) as Node[]) documents.push(readDoc(m[1], d ?? {}))
      else if (k.startsWith('Zestaw') && v && typeof v === 'object')
        for (const z of (Array.isArray(v) ? v : [v]) as Node[]) collect(z)
    }
  }
  collect(kedu)
  if (!documents.length)
    throw new Error('W pliku nie ma dokumentów ZUS (DRA, RCA, RSA, zgłoszeń). Czy to na pewno plik KEDU?')
  const dras = documents.filter(d => d.type === 'DRA')
  const toPay = dras.length
    ? r2(
        dras.reduce(
          (s, d) =>
            s +
            amountOf(
              d.sections.flatMap(x => x.fields),
              'IX.02',
            ),
          0,
        ),
      )
    : null
  return { program: programText, documents, checks: checks(documents), toPay }
}
