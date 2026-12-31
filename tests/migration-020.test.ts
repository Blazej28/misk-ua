import { describe, it, expect } from 'vitest'
import fs from 'fs'
import path from 'path'

// Moduły Kadry, Polisy i Dokumenty: każda tabela używana przez ich trasy API musi powstać w migracji 020
const root = path.resolve(__dirname, '..')
// (listy obecności i rachunki doszły w migracjach 028 i 030, szablony umów w 129, historia ubezpieczeń w 146, ZUS klientów w 140, parametry płacowe w 150, delegacje i wartościowanie stanowisk w 160, wymagane dokumenty na stanowiskach w 210, rejestr umów w 189, табелі годин бригадирів w 271)
const read = (f: string) => fs.readFileSync(path.join(root, 'scripts', f), 'utf8')
const sql020 = read('020-dokumenty-polisy-kadry.sql')
const sql =
  sql020 +
  read('028-listy-obecnosci-rachunki.sql') +
  read('030-dokumenty-zleceniobiorcow.sql') +
  read('129-szablony-umow.sql') +
  read('146-historia-ubezpieczen.sql') +
  read('140-zus-klientow.sql') +
  read('150-listy-plac-naliczanie.sql') +
  read('160-noty-delegacje-protokoly-staz.sql') +
  read('190-dokumentacja-bhp-badania.sql') +
  fs.readFileSync(path.join(root, 'scripts', '189-rejestr-umow-pracowniczych.sql'), 'utf8') +
  read('274-vidriadzhennia-za-kordon.sql') +
  read('271-tabeli-godyn-bryhadyriv.sql')
const rollback =
  read('020-dokumenty-polisy-kadry-ROLLBACK.sql') +
  read('028-listy-obecnosci-rachunki-ROLLBACK.sql') +
  read('030-dokumenty-zleceniobiorcow-ROLLBACK.sql') +
  read('129-szablony-umow-ROLLBACK.sql') +
  read('146-historia-ubezpieczen-ROLLBACK.sql') +
  read('140-zus-klientow-ROLLBACK.sql') +
  read('150-listy-plac-naliczanie-ROLLBACK.sql') +
  read('160-noty-delegacje-protokoly-staz-ROLLBACK.sql') +
  read('190-dokumentacja-bhp-badania-ROLLBACK.sql') +
  fs.readFileSync(path.join(root, 'scripts', '189-rejestr-umow-pracowniczych-ROLLBACK.sql'), 'utf8') +
  read('274-vidriadzhennia-za-kordon-ROLLBACK.sql') +
  read('271-tabeli-godyn-bryhadyriv-ROLLBACK.sql')

function walk(dir: string): string[] {
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .flatMap(e =>
      e.isDirectory() ? walk(path.join(dir, e.name)) : e.name === 'route.ts' ? [path.join(dir, e.name)] : [],
    )
}
const routes = [
  ...walk(path.join(root, 'app/api/hr')),
  ...walk(path.join(root, 'app/api/insurance-policies')),
  path.join(root, 'app/api/documents/upload/route.ts'),
  path.join(root, 'app/api/documents/list/route.ts'),
]
const existing = new Set(['companies', 'company_users', 'users', 'agency_placements', 'employee_sport_cards'])
const used = new Set<string>()
for (const f of routes) {
  for (const m of fs.readFileSync(f, 'utf8').matchAll(/\.from\(['"]([a-z_0-9]+)['"]\)/g)) used.add(m[1])
}

describe('migracja 020', () => {
  it.each([...used].filter(t => !existing.has(t)))('tworzy tabelę %s i ma ją w rollbacku', t => {
    expect(sql).toMatch(new RegExp(`CREATE TABLE IF NOT EXISTS public\\.${t} \\(`))
    expect(rollback).toContain(`DROP TABLE IF EXISTS public.${t};`)
  })
  it('nie daje praw rolom publicznym i włącza RLS', () => {
    expect(sql).toContain('ENABLE ROW LEVEL SECURITY')
    expect(sql).toContain('REVOKE ALL ON public.%I FROM anon, authenticated')
    expect(sql).not.toMatch(/GRANT [^;]* TO (anon|authenticated)/)
    expect(sql020).not.toMatch(/\bDROP\b/)
  })
})
