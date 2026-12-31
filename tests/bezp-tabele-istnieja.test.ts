/**
 * kod odwoływał się do 10 tabel, których nie ma w bazie (martwe trasy i funkcje – zawsze błąd 42P01).
 * Strażnik: każda tabela z `.from('…')` w app/, lib/, components/ jest w db/schemat-public.sql, w migracji scripts/*.sql
 * albo w schemacie bazy wiedzy db/wiedza/*.sql.
 */
import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync, statSync } from 'fs'
import path from 'path'

const root = path.resolve(__dirname, '..')

/** Wyjątki czekające na decyzję – trasa zwraca 503, zanim dotknie tabeli (app/api/ai/answer-feedback). */
const PENDING: Record<string, string> = {
  ai_answer_feedback: 'app/api/ai/answer-feedback/route.ts',
  ai_response_templates: 'app/api/ai/answer-feedback/route.ts',
  misk_applied_migrations: 'lib/nimda/mission-control-server.ts', // tabelę zakłada workflow „Migracje bazy”
}

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name.startsWith('.')) continue
    const p = path.join(dir, name)
    if (statSync(p).isDirectory()) walk(p, out)
    else if (/\.(ts|tsx)$/.test(name)) out.push(p)
  }
  return out
}

function knownTables(): Set<string> {
  const known = new Set<string>()
  const schema = readFileSync(path.join(root, 'db/schemat-public.sql'), 'utf8')
  for (const m of schema.matchAll(/CREATE (?:TABLE|VIEW|MATERIALIZED VIEW) public\.([a-z_0-9]+)/g)) known.add(m[1])
  const dir = path.join(root, 'scripts')
  for (const f of readdirSync(dir)) {
    if (!f.endsWith('.sql') || /ROLLBACK/i.test(f)) continue
    const sql = readFileSync(path.join(dir, f), 'utf8')
    const re =
      /CREATE\s+(?:OR\s+REPLACE\s+)?(?:TABLE|VIEW|MATERIALIZED VIEW)\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:public\.)?([A-Za-z_0-9]+)/gi
    for (const m of sql.matchAll(re)) known.add(m[1].toLowerCase())
  }
  // baza wiedzy (kompendium, osobny projekt Supabase) – schemat w db/wiedza/*.sql
  const wiedza = path.join(root, 'db/wiedza')
  for (const f of readdirSync(wiedza)) {
    if (!f.endsWith('.sql') || /ROLLBACK/i.test(f)) continue
    const sql = readFileSync(path.join(wiedza, f), 'utf8')
    for (const m of sql.matchAll(/CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:public\.)?([A-Za-z_0-9]+)/gi))
      known.add(m[1].toLowerCase())
  }
  return known
}

describe('tabele używane w kodzie istnieją w bazie', () => {
  it('każde .from(tabela) ma tabelę w schemacie albo w migracji', () => {
    const known = knownTables()
    expect(known.size).toBeGreaterThan(300)
    const missing: string[] = []
    for (const f of ['app', 'lib', 'components'].flatMap(d => walk(path.join(root, d)))) {
      const src = readFileSync(f, 'utf8')
      const rel = path.relative(root, f)
      for (const m of src.matchAll(/\.from\(\s*['"]([a-z_0-9]+)['"]\s*\)/g)) {
        if (/storage\s*$/.test(src.slice(Math.max(0, m.index! - 40), m.index!))) continue
        const t = m[1]
        if (known.has(t) || PENDING[t] === rel) continue
        missing.push(`${rel}: ${t}`)
      }
    }
    expect([...new Set(missing)]).toEqual([])
  })

  it('trasa oceny odpowiedzi AI nie dotyka brakujących tabel (503 przed zapytaniem)', () => {
    const src = readFileSync(path.join(root, 'app/api/ai/answer-feedback/route.ts'), 'utf8')
    expect(src).toMatch(/const FEEDBACK_TABLES_READY = false/)
    for (const fn of ['POST', 'GET']) {
      const body = src.slice(src.indexOf(`export async function ${fn}(`))
      const guard = body.indexOf('if (!FEEDBACK_TABLES_READY) return feedbackOff()')
      const firstQuery = body.indexOf(".from('ai_answer_feedback')")
      expect(guard, fn).toBeGreaterThan(0)
      expect(guard, fn).toBeLessThan(firstQuery)
    }
  })
})
