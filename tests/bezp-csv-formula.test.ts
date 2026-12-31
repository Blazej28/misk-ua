import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { historyCsv, type ActivityRow } from '@/lib/activity-log/core'

// eksporty CSV chronią przed formułami arkusza (=, +, -, @, tabulator, CR na początku komórki)
const row = (o: Partial<ActivityRow>) =>
  ({
    id: 1,
    company_id: 'c1',
    actor: 'u1',
    op_id: 'o1',
    table_name: 'contractors',
    row_key: 'k',
    parent_key: null,
    action: 'INSERT',
    record_label: '=HYPERLINK("http://evil.example","Kliknij")',
    page: null,
    old_data: null,
    new_data: { name: '=1+1' },
    undoable: false,
    undo_block: null,
    undone_at: null,
    undone_by: null,
    created_at: '2026-12-16T10:00:00Z',
    ...o,
  }) as unknown as ActivityRow

describe('Historia zmian – CSV bez formuł', () => {
  it('nazwa rekordu i osoba zaczynające się od =, @, + dostają apostrof', () => {
    const out = historyCsv([row({})], { u1: '@SUM(A1)' }, s => s)
    const cells = out.split('\r\n')[1].split(';')
    expect(cells.some(c => /^"?[=@+\-\t\r]/.test(c))).toBe(false)
    expect(out).toContain(`"'=HYPERLINK(""http://evil.example"",""Kliknij"")"`)
    expect(out).toContain(`'@SUM(A1)`)
  })
})

// Każdy plik, który sam składa komórki CSV (cudzysłów podwajany jak w CSV), używa wspólnego noFormula
const SKIP = new Set([
  // stały wzór pliku bez danych użytkownika
  'app/(dashboard)/invoices/zakupy-z-platform/page.tsx',
  // moduł biura – do poprawy osobno (równoległe prace w tych plikach), zgłoszone w raporcie naprawy
  'app/(dashboard)/companies/czas-pracy/page.tsx',
  'components/office/document-counters.tsx',
])
function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) walk(p, out)
    else if (/\.(ts|tsx)$/.test(name)) out.push(p)
  }
  return out
}

describe('wszystkie eksporty CSV przez noFormula', () => {
  it('brak eksportu CSV bez ochrony przed formułami', () => {
    const bad = ['app', 'lib', 'components']
      .flatMap(d => walk(d))
      .filter(f => !SKIP.has(f))
      .filter(f => {
        const s = readFileSync(f, 'utf8')
        return s.includes(`.replace(/"/g, '""')`) && !s.includes('noFormula')
      })
    expect(bad).toEqual([])
  })
})
