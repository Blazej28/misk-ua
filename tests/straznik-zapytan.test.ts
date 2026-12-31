/**
 * Strażnicy zapytań do bazy:
 *  1. trasa API, która czyta operacje bankowe, musi stosować ukrywanie rachunków przed księgową,
 *  2. zagnieżdżony select („tabela(kolumny)”) musi mieć dokładnie jedno powiązanie w schemacie – przy kilku
 *     kluczach obcych bez wskazania (`tabela!klucz`) PostgREST zwraca błąd i ekran jest pusty.
 */
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'

const root = path.resolve(__dirname, '..')

function walk(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) walk(p, out)
    else if (/\.tsx?$/.test(e.name)) out.push(p)
  }
  return out
}
const rel = (f: string) => path.relative(root, f)

describe('rachunki ukryte przed księgową', () => {
  it('każda trasa API z operacjami bankowymi stosuje regułę widoczności', () => {
    const bad = walk(path.join(root, 'app/api'))
      .filter(f => {
        const src = readFileSync(f, 'utf8')
        return src.includes("from('bank_transactions')") && !src.includes('@/lib/bank/accountant-visibility')
      })
      .map(rel)
    // Zadania w tle, superadmin i trasy, które nie oddają operacji osobie – dopisz z powodem
    const ALLOWED = new Set<string>([])
    expect(bad.filter(f => !ALLOWED.has(f))).toEqual([])
  })
})

const schema = readFileSync(path.join(root, 'db/schemat-public.sql'), 'utf8')
const tables = new Set([...schema.matchAll(/^CREATE TABLE public\.(\w+) \(/gm)].map(m => m[1]))
const fks = [
  ...schema.matchAll(
    /ALTER TABLE ONLY public\.(\w+)\n\s+ADD CONSTRAINT (\w+) FOREIGN KEY \(([^)]+)\) REFERENCES public\.(\w+)\(/g,
  ),
].map(m => ({ from: m[1], name: m[2], cols: m[3], to: m[4] }))
const between = (a: string, b: string) => fks.filter(k => (k.from === a && k.to === b) || (k.from === b && k.to === a))
/** Powiązanie przez tabelę łączącą (wiele do wielu) */
const viaJunction = (a: string, b: string) =>
  fks.some(k => k.to === a && fks.some(l => l.from === k.from && l.to === b && l.name !== k.name))

interface Embed {
  table: string
  hint: string | null
  inner: string
}
/** „id, alias:users!klucz!inner(id, name)” → powiązane tabele z tego poziomu. */
function embeds(select: string): Embed[] {
  const out: Embed[] = []
  let depth = 0
  let word = ''
  let start = 0
  for (let i = 0; i < select.length; i++) {
    const c = select[i]
    if (c === '(') {
      if (depth++ === 0) start = i + 1
    } else if (c === ')') {
      if (--depth === 0) {
        const [name, ...mods] = word.trim().split(':').pop()!.split('!')
        const hint = mods.find(m => m !== 'inner' && m !== 'left') ?? null
        out.push({ table: name.replace(/^\.\.\./, ''), hint, inner: select.slice(start, i) })
        word = ''
      }
    } else if (depth === 0) word = c === ',' ? '' : word + c
  }
  return out
}

function problems(table: string, select: string): string[] {
  return embeds(select).flatMap(e => {
    // nazwa kolumny albo klucza zamiast tabeli, count(), widoki – poza zakresem strażnika
    if (!tables.has(table) || !tables.has(e.table)) return []
    const links = between(table, e.table)
    const hit = e.hint ? links.filter(k => k.name === e.hint || k.cols === e.hint) : links
    const own =
      hit.length === 1 || (!hit.length && !e.hint && viaJunction(table, e.table))
        ? []
        : [`${table} → ${e.table}${e.hint ? `!${e.hint}` : ''}: ${hit.length ? 'kilka powiązań' : 'brak powiązania'}`]
    return [...own, ...problems(e.table, e.inner)]
  })
}

function selects(file: string): { table: string; select: string; line: number }[] {
  const src = readFileSync(file, 'utf8')
  if (!src.includes('.from(')) return []
  const sf = ts.createSourceFile(file, src, ts.ScriptTarget.Latest, true)
  const out: { table: string; select: string; line: number }[] = []
  const visit = (n: ts.Node) => {
    if (
      ts.isCallExpression(n) &&
      ts.isPropertyAccessExpression(n.expression) &&
      n.expression.name.text === 'from' &&
      n.arguments.length === 1 &&
      ts.isStringLiteral(n.arguments[0])
    ) {
      let c: ts.Node = n
      while (ts.isPropertyAccessExpression(c.parent) && ts.isCallExpression(c.parent.parent)) {
        const call: ts.CallExpression = c.parent.parent
        const arg = call.arguments[0]
        if (c.parent.name.text === 'select' && arg && ts.isStringLiteralLike(arg))
          out.push({
            table: n.arguments[0].text,
            select: arg.text,
            line: sf.getLineAndCharacterOfPosition(n.getStart()).line + 1,
          })
        c = call
      }
    }
    ts.forEachChild(n, visit)
  }
  visit(sf)
  return out
}

describe('zagnieżdżone selecty', () => {
  it('rozbiera zapis PostgREST', () => {
    expect(embeds('id, a:users!x_fkey!inner(id, b(c)), companies(name)')).toEqual([
      { table: 'users', hint: 'x_fkey', inner: 'id, b(c)' },
      { table: 'companies', hint: null, inner: 'name' },
    ])
    expect(tables.size).toBeGreaterThan(300)
    expect(fks.length).toBeGreaterThan(500)
  })

  it('każde powiązanie jest w schemacie i jest jednoznaczne', () => {
    const bad = ['app', 'lib']
      .flatMap(d => walk(path.join(root, d)))
      .flatMap(f => selects(f).flatMap(s => problems(s.table, s.select).map(p => `${rel(f)}:${s.line} ${p}`)))
    expect(bad).toEqual([])
  }, 60_000)
})
