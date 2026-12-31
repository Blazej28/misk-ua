import { NA_INSURERS, NA_KEYWORDS } from './next-actions-texts'

/**
 * „Co z tym zrobić?” – wstępne rozpoznanie dokumentu i kolejność proponowanych akcji (bez AI i bez bazy).
 * Rodzaj z odczytu AI przy zapisie (document_type) + słowa z nazwy pliku, tematu i nadawcy maila.
 */

export const DOC_ACTIONS = [
  'purchase',
  'invoice',
  'protocol',
  'policy',
  'license',
  'worker',
  'contract',
  'project',
  'coworker',
  'mail',
  'sign',
  'tax',
  'inspection',
  'save',
] as const
export type DocAction = (typeof DOC_ACTIONS)[number]

export const DOC_KINDS = [
  'cost_invoice',
  'sales_invoice',
  'receipt',
  'protocol',
  'policy',
  'license',
  'contract',
  'employee',
  'bhp',
  'offer',
  'tender',
  'official',
  'bank',
  'payroll',
  'other',
] as const
export type DocKind = (typeof DOC_KINDS)[number]

export interface KindInput {
  documentType: string | null
  taxAuthority?: string | null
  fileName: string
  /** Temat maila, nadawca, kontrahent, opis – wszystko, co pomaga rozpoznać dokument */
  texts?: (string | null | undefined)[]
}

/** Małe litery bez znaków diakrytycznych (ł → l). */
export function plain(s: string): string {
  return s
    .toLowerCase()
    .replace(/ł/g, 'l')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[_.\-–]+/g, ' ')
}

/**
 * Rodzaj dokumentu. confident = false, gdy nie wiemy (wtedy pokazujemy pełną listę akcji).
 * Nazwa pliku waży więcej niż temat maila (w jednym mailu bywa polisa i faktura).
 */
export function detectKind(input: KindInput): { kind: DocKind; confident: boolean } {
  const t = input.documentType ?? 'other'
  const name = plain(input.fileName)
  const ctx = plain((input.texts ?? []).filter(Boolean).join(' '))
  const kw = (k: string, s: string) => NA_KEYWORDS[k]?.test(s) ?? false

  // Rodzaje pewne z odczytu AI
  if (t === 'cost_invoice' || t === 'invoice')
    return { kind: kw('policy', name) && !kw('invoice', name) ? 'policy' : 'cost_invoice', confident: true }
  if (t === 'sales_invoice') return { kind: 'sales_invoice', confident: true }
  if (t === 'receipt') return { kind: 'receipt', confident: true }
  if (t === 'protocol') return { kind: 'protocol', confident: true }
  if (t === 'policy') return { kind: 'policy', confident: true }
  if (t === 'license') return { kind: 'license', confident: true }
  if (t === 'bank_statement') return { kind: 'bank', confident: true }
  if (t === 'zus_transfer' || t === 'tax_transfer' || input.taxAuthority) return { kind: 'official', confident: true }

  // Nazwa pliku: najpierw rzeczy pracownika (umowa o pracę to nie „umowa” firmy), potem reszta
  const order: [string, DocKind][] = [
    ['bhp', 'bhp'],
    ['employee', 'employee'],
    ['policy', 'policy'],
    ['license', 'license'],
    ['protocol', 'protocol'],
    ['tender', 'tender'],
    ['offer', 'offer'],
    ['official', 'official'],
    ['contract', 'contract'],
    ['receipt', 'receipt'],
    ['invoice', 'cost_invoice'],
    ['bank', 'bank'],
  ]
  for (const [k, kind] of order) if (kw(k, name)) return { kind, confident: true }
  if (t === 'contract') return { kind: 'contract', confident: true }
  // Temat / nadawca: słabsza wskazówka
  for (const [k, kind] of order) if (kw(k, ctx)) return { kind, confident: kind !== 'cost_invoice' }
  return { kind: 'other', confident: false }
}

/** Kolejność akcji dla rodzaju: pierwsze 3 to propozycja MiSKi. */
const RANK: Record<DocKind, DocAction[]> = {
  cost_invoice: ['purchase', 'project', 'coworker'],
  receipt: ['purchase', 'project', 'coworker'],
  sales_invoice: ['project', 'mail', 'coworker'],
  protocol: ['protocol', 'invoice', 'sign'],
  policy: ['policy', 'coworker', 'save'],
  license: ['license', 'save', 'coworker'],
  contract: ['contract', 'sign', 'project'],
  employee: ['worker', 'coworker', 'save'],
  bhp: ['worker', 'save', 'coworker'],
  offer: ['project', 'coworker', 'mail'],
  tender: ['project', 'coworker', 'contract'],
  official: ['inspection', 'tax', 'coworker'],
  bank: ['save', 'coworker'],
  payroll: ['save', 'coworker'],
  other: [],
}

export interface ActionAvailability {
  canInvoice: boolean
  canProtocols: boolean
  canHr: boolean
  canPolicies: boolean
  /** Moje dokumenty → Licencje (każdy z dostępem do dokumentów firmy poza rolą Pracownik) */
  canLicenses?: boolean
  canFolders: boolean
  canProjects: boolean
  inMail: boolean
  /** Wszystkie pliki to PDF */
  allPdf: boolean
  /** Wszystkie pliki to PDF albo zdjęcia (do odczytu AI) */
  allReadable: boolean
  /** Kilka dokumentów naraz: akcje z oknem dla jednego pliku (protokół, faktura, podpis) wymagają wyboru pliku */
  many: boolean
}

export function availableActions(a: ActionAvailability): DocAction[] {
  return DOC_ACTIONS.filter(x => {
    switch (x) {
      case 'purchase':
        return a.allReadable
      case 'invoice':
        return a.canInvoice && a.allReadable
      case 'protocol':
        return a.canInvoice && a.allReadable && (a.inMail || a.canProtocols)
      case 'policy':
        return a.canPolicies
      case 'license':
        return !!a.canLicenses
      case 'worker':
        return a.canHr
      case 'contract':
      case 'inspection':
        return a.canFolders
      case 'project':
        return a.canProjects
      case 'mail':
        return a.inMail
      case 'sign':
        return a.allPdf
      default:
        return true
    }
  })
}

/**
 * Propozycja MiSKi (top) i reszta akcji. Przy kilku dokumentach różnych rodzajów: akcje wspólne
 * dla większości, a przy rodzajach niepewnych – pełna lista bez propozycji.
 */
export function rankActions(
  kinds: { kind: DocKind; confident: boolean }[],
  available: DocAction[],
): { top: DocAction[]; rest: DocAction[] } {
  const known = kinds.filter(k => k.confident && k.kind !== 'other')
  if (!known.length) return { top: [], rest: available }
  const score = new Map<DocAction, number>()
  for (const k of known) RANK[k.kind].forEach((a, i) => score.set(a, (score.get(a) ?? 0) + (3 - i)))
  const top = [...score.entries()]
    .filter(([a]) => available.includes(a))
    .sort((x, y) => y[1] - x[1])
    .slice(0, 3)
    .map(([a]) => a)
  return { top, rest: available.filter(a => !top.includes(a)) }
}

/** Litery i cyfry (także cyrylica w wersji UA); reszta zamieniona na spacje. */
const words = (s: string) =>
  ` ${plain(s)
    .replace(/[^a-z0-9а-яіїєґ]+/g, ' ')
    .trim()} `

/** Ubezpieczyciel wymieniony w tekście (np. „warta”). */
export function insurerIn(text: string): string | null {
  const p = words(text)
  return NA_INSURERS.find(n => p.includes(` ${n} `)) ?? null
}

/** Numer polisy z „Moje polisy” w tekście (porównanie bez spacji i myślników, min. 5 znaków). */
export function numberIn(text: string, number: string | null | undefined): boolean {
  const n = (number ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '')
  if (n.length < 5) return false
  return text
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .includes(n)
}

/** Imię i nazwisko osoby w tekście (oba słowa, bez znaczenia kolejność i polskie znaki). */
export function personIn(text: string, first: string, last: string): boolean {
  const p = words(text)
  const f = plain(first).trim()
  const l = plain(last).trim()
  if (l.length < 3) return false
  const hasLast = p.includes(` ${l} `)
  return hasLast && (f.length < 2 || p.includes(` ${f} `) || p.includes(` ${f[0]} `))
}

/** Nazwa projektu / budowy w tekście (cała nazwa, min. 4 znaki). */
export function projectIn(text: string, name: string, contractNumber?: string | null): boolean {
  const p = words(text)
  const n = words(name).trim()
  if (n.length >= 4 && p.includes(` ${n} `)) return true
  return !!contractNumber && numberIn(text, contractNumber)
}
