import { createHash } from 'node:crypto'
import { procedureText } from './texts'

/**
 * Wersja procedury AML biura według aktualnego brzmienia ustawy AML – część bez bazy.
 * Wzór (procedureText) opisuje stan prawny z PROCEDURE_LAW_DATE. Gdy kompendium ma nowsze brzmienie artykułu,
 * na którym opiera się punkt procedury, MiSK dopisuje w tym punkcie nowe brzmienie zmienionych ustępów (dosłownie
 * z ustawy, bez SI) i proponuje biuru nową wersję. Zmiany innych artykułów procedury nie dotyczą.
 * Po poprawieniu samego wzoru: podnieś PROCEDURE_LAW_DATE do daty brzmienia, które wzór już uwzględnia.
 */

export const AML_ACT = 'DU/2018/723'
export const PROCEDURE_LAW_DATE = '2026-10-08'

/** Artykuły ustawy AML, na których opierają się punkty wzoru (indeks punktu od 0). */
export const SECTION_ARTICLES: string[][] = [
  ['50'],
  ['6', '7', '8'],
  ['27', '28'],
  ['33', '34', '35', '36', '37', '38', '39', '40', '41', '42', '43', '44', '45', '46', '61a', '117', '118'],
  ['72'],
  ['54', '74', '86', '89'],
  ['49'],
  ['52', '53', '53a'],
]
const ARTICLES = new Set(SECTION_ARTICLES.flat())
const articleOf = (unit: string) => unit.replace(/^art\.\s*/i, '').trim()
export const PROCEDURE_UNITS = [...ARTICLES].map(a => `art. ${a}`)

/** Data ostatniej nowelizacji, gdy wszystkie już obowiązują; null, gdy któraś dopiero wejdzie w życie. */
export function allEffectiveFrom(pending: { date?: string | null }[] | null | undefined, today: string) {
  const dates = (pending ?? []).map(p => p.date ?? '9999-12-31').sort()
  const last = dates.at(-1)
  return last && last <= today ? last : null
}

/** Nowelizacje przejrzane ręcznie, które nie zmieniają procedury biura rachunkowego. */
const REVIEWED: Record<string, string> = {
  'DU/2026/875': 'Dotyczy rejestru działalności na rzecz spółek lub trustów. Nie zmienia procedury biura.',
  'DU/2026/1206': 'Dotyczy banków i oddziałów z państw trzecich. Nie zmienia procedury biura.',
}

export interface UnitVersion {
  unit: string
  body: string
  valid_from: string
  valid_to: string | null
}
export interface ProcedureChange {
  unit: string
  /** od kiedy kompendium ma nowe brzmienie (data tekstu ujednoliconego) */
  date: string
  /** nowe albo zmienione ustępy; pusta lista = tylko skreślenia */
  added: string[]
  /** ustępy, których już nie ma (dawne brzmienie) */
  removed: string[]
}
export interface ProcedureDoc {
  title: string
  print: string
  signPlace: string
  signWho: string
  sections: { h: string; p: string[] }[]
}

const clean = (s: string) =>
  s
    .replace(/-\n/g, '')
    .replace(/\s+/g, ' ')
    .replace(/ ([.,;:])/g, '$1')
    .trim()
/** Zmiany przejrzane ręcznie, bez znaczenia dla biura (DU/2026/1206: nowa nazwa oddziałów banków w art. 89). */
const NEUTRAL: [string, string][] = [['oddziałówbankówzagranicznych', 'oddziałówzpaństwtrzecich']]
const same = (s: string) =>
  NEUTRAL.reduce(
    (t, [a, b]) => t.replaceAll(a, b),
    clean(s)
      .replace(/[\s-]+/g, '')
      .toLowerCase(),
  )

/**
 * Tekst ujednolicony Kancelarii Sejmu pokazuje przyszłe zmiany jako „[dotychczasowe] <nowe>”. Do dnia wejścia w życie
 * obowiązuje pierwsze, potem drugie.
 */
export const wording = (body: string, effective: boolean) =>
  (effective ? body.replace(/\[[^\]]*\]/g, '') : body.replace(/<[^>]*>/g, '')).replace(/[[\]<>]/g, '')

/** Artykuł → ustępy („Art. 49. 1. …”, „2. …”); artykuł bez ustępów to jedna część. */
export function paragraphs(body: string): string[] {
  return body
    .replace(/^\s*Art\.\s*\d+[a-z]*\.\s*/i, '')
    .split(/\n(?=\d+[a-z]*\.\s)/)
    .map(clean)
    .filter(Boolean)
}

/** Różnice między brzmieniem, które zna wzór, a obecnym. Zmiana samego podziału wierszy to nie zmiana. */
export function procedureChanges(
  units: UnitVersion[],
  /** data ostatniej ogłoszonej nowelizacji, gdy wszystkie już weszły w życie (tekst w nawiasach <> obowiązuje) */
  effectiveFrom: string | null = null,
  since = PROCEDURE_LAW_DATE,
): ProcedureChange[] {
  const out: ProcedureChange[] = []
  for (const unit of PROCEDURE_UNITS) {
    const all = units.filter(u => u.unit === unit)
    const now = all.find(u => !u.valid_to)
    const before = all.filter(u => u.valid_from <= since).sort((a, b) => b.valid_from.localeCompare(a.valid_from))[0]
    if (!now && !before) continue
    const a = before ? paragraphs(wording(before.body, false)) : []
    const b = now ? paragraphs(wording(now.body, !!effectiveFrom)) : []
    const had = new Set(a.map(same))
    const has = new Set(b.map(same))
    const added = b.filter(p => !had.has(same(p)))
    const removed = a.filter(p => !has.has(same(p)))
    if (added.length || removed.length)
      out.push({
        unit,
        date: now === before ? effectiveFrom! : (now?.valid_from ?? before!.valid_to ?? since),
        added,
        removed,
      })
  }
  return out
}

/** Klucz wersji: data wzoru i treść zmian (bez dat, bo ponowna publikacja tego samego tekstu to nie nowa zmiana). */
export const lawKey = (changes: ProcedureChange[]) =>
  [
    PROCEDURE_LAW_DATE,
    ...changes.map(
      c =>
        `${articleOf(c.unit)}:${createHash('sha256')
          .update(JSON.stringify([c.added.map(same), c.removed.map(same)]))
          .digest('hex')
          .slice(0, 12)}`,
    ),
  ].join('|')

export const plDate = (iso: string) => iso.slice(0, 10).split('-').reverse().join('.')

export function buildProcedure(
  o: { office: string; responsible: string | null; adopted: string | null },
  changes: ProcedureChange[],
): ProcedureDoc {
  const doc = procedureText({ ...o, adopted: o.adopted ? plDate(o.adopted) : null })
  const lawDate = changes.reduce((d, c) => (c.date > d ? c.date : d), PROCEDURE_LAW_DATE)
  return {
    ...doc,
    sections: doc.sections.map((s, i) => {
      const own = changes.filter(c => SECTION_ARTICLES[i]?.includes(articleOf(c.unit)))
      const p = [...s.p]
      if (i === 0) p.push(`Procedura uwzględnia ustawę w brzmieniu z ${plDate(lawDate)}.`)
      for (const c of own) {
        if (c.added.length) {
          p.push(
            `Zmiana przepisów: ${c.unit} ustawy, brzmienie z ${plDate(c.date)}. Biuro stosuje poniższe przepisy, także gdy wcześniejszy opis w tym punkcie jest inny:`,
            ...c.added.map(x => `„${x}”`),
          )
        } else
          p.push(
            `Zmiana przepisów: z ${c.unit} ustawy (brzmienie z ${plDate(c.date)}) skreślono: ${c.removed.map(x => `„${x}”`).join(' ')} Biuro nie stosuje już tego przepisu.`,
          )
      }
      return { ...s, p }
    }),
  }
}

export interface UpcomingChange {
  eli: string
  date: string
  note: string
}

/** Ogłoszone nowelizacje, których tekst ustawy w kompendium jeszcze nie zawiera. */
export function upcomingChanges(pending: { id: string; date?: string | null }[] | null | undefined): UpcomingChange[] {
  return (pending ?? [])
    .filter((p): p is { id: string; date: string } => !!p.date)
    .map(p => ({
      eli: p.id,
      date: p.date,
      note:
        REVIEWED[p.id] ??
        'Gdy Kancelaria Sejmu opublikuje nowe brzmienie ustawy, MiSK porówna je z procedurą. Jeśli procedurę trzeba zmienić, przygotuje nową wersję i powiadomi biuro.',
    }))
}
