/**
 * Audyt 360 PERF-07: zapytanie dzielone na strony (.range) musi kończyć sortowanie kluczem unikalnym. Przy wielu
 * wierszach z tą samą datą kolejne strony mają inną kolejność remisów: jeden wiersz wypada, inny wraca drugi raz
 * (zmierzone na magazynie: 21 zgubionych i 21 podwójnych ruchów na 20 tys.).
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const schema = readFileSync('db/schemat-public.sql', 'utf8')
/** tabela → zestawy kolumn, które wskazują jeden wiersz (klucze główne i unikalne bez warunku) */
const unique = new Map<string, string[][]>()
const add = (table: string, cols: string) => {
  const list = cols.split(',').map(c => c.trim())
  if (list.every(c => /^\w+$/.test(c))) unique.set(table, [...(unique.get(table) ?? []), list])
}
for (const m of schema.matchAll(
  /ALTER TABLE ONLY public\.(\w+)\s+ADD CONSTRAINT \w+ (?:PRIMARY KEY|UNIQUE) \(([^)]+)\)/g,
))
  add(m[1], m[2])
for (const m of schema.matchAll(/CREATE UNIQUE INDEX \w+ ON public\.(\w+) USING btree \(([^)]+)\);/g)) add(m[1], m[2])

const files = (dir: string): string[] =>
  readdirSync(dir).flatMap(f => {
    const p = join(dir, f)
    return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(f) ? [p] : []
  })

/** Tabele spoza schematu public tej bazy (baza przepisów) albo dodane po ostatnim zrzucie schematu */
for (const [table, key] of [
  ['tutorial_voice_clips', 'clip_id'],
  // scripts/285 (zrzut schematu odświeży się po migracji)
  ['infra_costs_daily', 'day, provider, service'],
])
  if (!unique.has(table)) add(table, key)

/** Zapytanie składane w zmiennej: tabeli albo sortowania nie widać w tym samym łańcuchu. Sprawdzone ręcznie. */
const CHECKED: Record<string, string> = {
  'lib/supabase/fetch-all.ts': 'pomocnik: allRows / firstRows same dokładają klucz',
  'app/api/ksef/invoices/route.ts': 'bySeller i withTiebreak kończą sortowanie na id',
  'lib/billing/communication-costs.ts': 'funkcja bazy z grupowaniem: sortowanie po wszystkich kolumnach grupy',
  'lib/security/reencrypt.ts': 'tabela i klucz główny z listy (order(t.pk))',
}

export function unstablePages(src: string): { line: number; table: string | null; order: string[] }[] {
  const out: { line: number; table: string | null; order: string[] }[] = []
  for (const m of src.matchAll(/\.range\(/g)) {
    const before = src.slice(Math.max(0, m.index - 1500), m.index)
    const at = [...before.matchAll(/\.from\(\s*'(\w+)'\s*,?\s*\)/g)].at(-1)
    const chain = at ? before.slice(at.index) : before
    const order = [...chain.matchAll(/\.order\(\s*'(\w+)'/g)].map(o => o[1])
    const table = at?.[1] ?? null
    // Kolumna zawężona do jednej wartości (.eq) też wskazuje wiersz razem z sortowaniem
    const fixed = [...chain.matchAll(/\.eq\(\s*'(\w+)'/g)].map(o => o[1])
    const keys = (table && unique.get(table)) || [['id']]
    if (keys.some(k => k.some(c => order.includes(c)) && k.every(c => order.includes(c) || fixed.includes(c)))) continue
    out.push({ line: src.slice(0, m.index).split('\n').length, table, order })
  }
  return out
}

describe('strony zapytań w stałej kolejności', () => {
  it('wykrywa sortowanie tylko po dacie', () => {
    const q = (o: string) => `db.from('warehouse_moves').select('id').order('move_date')${o}.range(0, 999)`
    expect(unstablePages(q(''))).toHaveLength(1)
    expect(unstablePages(q(".order('id')"))).toHaveLength(0)
  })

  it('każde .range() w kodzie kończy się kluczem unikalnym', () => {
    const bad = [...files('app'), ...files('lib')]
      .filter(f => !(f in CHECKED))
      .flatMap(f => unstablePages(readFileSync(f, 'utf8')).map(b => `${f}:${b.line} ${b.table} [${b.order}]`))
    expect(bad).toEqual([])
  })

  it('allRows / rowsIn / firstRows na tabeli bez kolumny id podają swój klucz (PERF-06)', () => {
    const tables = new Map(
      [...schema.matchAll(/CREATE TABLE public\.(\w+) \(\n([\s\S]*?)\n\);/g)].map(m => [m[1], /^\s+id /m.test(m[2])]),
    )
    expect(tables.get('aml_office_settings')).toBe(false)
    const bad: string[] = []
    for (const f of [...files('app'), ...files('lib')]) {
      const src = readFileSync(f, 'utf8')
      for (const m of src.matchAll(/\b(?:allRows|rowsIn|firstRows)(?:<[^>(]*>)?\(/g)) {
        let depth = 1
        let i = m.index + m[0].length
        for (; i < src.length && depth > 0; i++) depth += src[i] === '(' ? 1 : src[i] === ')' ? -1 : 0
        const call = src.slice(m.index, i)
        const table = call.match(/\.from\(\s*'(\w+)'/)?.[1]
        if (table && tables.get(table) === false && !/\bkey:|firstRows/.test(call))
          bad.push(`${f}:${src.slice(0, m.index).split('\n').length} ${table}`)
      }
    }
    expect(bad).toEqual([])
  })
})
