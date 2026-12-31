/**
 * PostgREST (Supabase) oddaje najwyżej 1000 wierszy – `.limit(20000)` po cichu ucina wynik.
 * Crony przeglądające wszystkie firmy używają lib/supabase/fetch-all.ts; liczba pozostałych `.limit(>1000)`
 * nie może rosnąć (zapadka – nowy kod od razu z fetchAll).
 */
import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync, statSync } from 'fs'
import path from 'path'
import ts from 'typescript'

const root = path.resolve(__dirname, '..')
/** Stan po audycie architektury (20.12.2026: 265 → 259, audyt 360° 22.12.2026: 251 → 154 po bankach, fakturach, podatkach i biurze, → 4 po reszcie: same wzmianki w komentarzach). Zmniejszaj przy kolejnych poprawkach, nigdy nie zwiększaj. */
const MAX_LIMIT_OVER_1000 = 4

/**
 * Tabele z pieniędzmi, ilościami i godzinami: zapytanie bez limitu, stronicowania i bez konkretnego `*_id` też jest
 * ucinane na 1000. Nowy kod: allRows(zapytanie) albo rowsIn(ids, part => zapytanie).
 */
const MONEY = new Set(
  'sales_invoices ksef_imported_invoices bank_transactions sales_invoice_payments purchase_invoice_payments tax_obligation_payments payroll_entries gl_entries documents invoice_line_allocations sales_invoice_items site_work_entries project_expenses warehouse_moves received_delivery_note_lines invoice_products costing_materials costing_purchase_links'.split(
    ' ',
  ),
)
/**
 * Zapytania, których detektor nie rozpozna, a które mają granicę: `plik` → [ile, dlaczego]. Nowy wpis tylko z powodem;
 * każde inne zapytanie musi iść przez allRows / rowsIn.
 */
const BOUNDED_BY_HAND: Record<string, [number, string]> = {
  'app/api/invoicing/bank/purchase/[id]/route.ts': [1, 'allRows wokół filterTxQuery'],
  'app/api/invoicing/bank/transactions/route.ts': [4, 'byIds() stronicuje i sprawdza błąd'],
  'app/api/invoicing/payments/route.ts': [1, 'wpłaty jednej faktury'],
  'app/api/ksef/invoices/route.ts': [1, 'fetchAllByKey, limit w zapytaniu strony'],
  'app/api/ksiegowosc/roczne/route.ts': [1, 'kilka stałych kluczy dekretów roku'],
  'app/api/ksiegowosc/wycena-walut/route.ts': [1, 'dwa stałe klucze dekretów roku'],
  'lib/bank/dedupe.ts': [1, 'własna pętla range() do ostatniej strony'],
  'lib/invoicing/ksef-correction.ts': [1, 'korekty jednej faktury'],
  'lib/invoicing/payments.ts': [2, 'wpłaty jednej faktury'],
  'lib/ksef/related-invoice.ts': [1, '.limit(500) po sameSeller()'],
  'lib/ksef/sync-company.ts': [2, '.limit(1) po bySubject()'],
  'lib/warehouse/store.ts': [1, 'dwa klucze towaru'],
}

function unboundedMoney(file: string): string[] {
  const src = readFileSync(file, 'utf8')
  if (!src.includes('.from(')) return []
  const sf = ts.createSourceFile(file, src, ts.ScriptTarget.Latest, true)
  const out: string[] = []
  const visit = (n: ts.Node) => {
    if (
      ts.isCallExpression(n) &&
      ts.isPropertyAccessExpression(n.expression) &&
      n.expression.name.text === 'from' &&
      n.arguments.length === 1 &&
      ts.isStringLiteral(n.arguments[0]) &&
      MONEY.has(n.arguments[0].text)
    ) {
      let c: ts.Node = n
      const calls: string[] = []
      while (ts.isPropertyAccessExpression(c.parent) && ts.isCallExpression(c.parent.parent)) {
        const call = c.parent.parent
        calls.push(`${c.parent.name.text}(${call.arguments.map(a => a.getText()).join(',')})`)
        c = call
      }
      const bounded = calls.some(
        x =>
          /^(limit|range|single|maybeSingle|insert|update|upsert|delete)\(/.test(x) ||
          /head: true/.test(x) ||
          (/^eq\('(id|\w+_id)'/.test(x) && !/^eq\('company_id'/.test(x)) ||
          // Lista kluczy głównych daje najwyżej tyle wierszy, ile kluczy (długą listę baza odrzuca z błędem, nie ucina)
          /^in\('id'/.test(x),
      )
      let wrapped = false
      // Zapytanie zapisane w zmiennej i stronicowane niżej: `let q = db.from(…)…; await allRows(q)`
      const decl = ((): string | null => {
        for (let p: ts.Node | undefined = c.parent; p && !ts.isBlock(p); p = p.parent)
          if (ts.isVariableDeclaration(p) && ts.isIdentifier(p.name)) return p.name.text
          else if (ts.isAwaitExpression(p)) return null
        return null
      })()
      if (decl) {
        let scope: ts.Node = c
        while (scope.parent && !ts.isBlock(scope)) scope = scope.parent
        const later = src.slice(c.end, scope.end)
        if (
          new RegExp(
            `\\b(allRows|rowsIn|fetchAll\\w*|firstRows)(?:<\\w+>)?\\([^;]*?\\b${decl}\\b|\\b${decl}\\s*(\\.\\w+\\([^;]*?)?\\.(range|limit)\\(`,
          ).test(later)
        )
          wrapped = true
      }
      for (let p: ts.Node | undefined = c.parent, k = 0; p && k < 6; p = p.parent, k++)
        if (
          ts.isCallExpression(p) &&
          /^(allRows|rowsIn|fetchAll\w*|firstRows|distinctValues)$/.test(p.expression.getText())
        )
          wrapped = true
      if (calls.some(x => x.startsWith('select(')) && !bounded && !wrapped)
        out.push(`${path.relative(root, file)}:${sf.getLineAndCharacterOfPosition(n.getStart()).line + 1}`)
    }
    ts.forEachChild(n, visit)
  }
  visit(sf)
  return out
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

const over1000 = (src: string) =>
  [...src.matchAll(/\.limit\(\s*([\d_]+)\s*\)/g)].filter(m => Number(m[1].replace(/_/g, '')) > 1000).length

describe('.limit(>1000) – ucięcie max-rows', () => {
  it('crony przeglądające wszystkie firmy pobierają wszystkie strony', () => {
    for (const f of ['app/api/cron/przechowalnia/route.ts', 'app/api/cron/purchase-scans/route.ts']) {
      const src = readFileSync(path.join(root, f), 'utf8')
      expect(over1000(src), f).toBe(0)
      // fetchAll (wszystkie strony) albo distinctValues (różne firmy po indeksie)
      expect(src, f).toMatch(/fetchAll|distinctValues/)
    }
    const hr = readFileSync(path.join(root, 'lib/hr/attendance/reminders.ts'), 'utf8')
    const digest = hr.slice(hr.indexOf('export async function runMissingDocumentsDigest'))
    expect(digest.slice(0, digest.indexOf('const moduleOff'))).not.toMatch(/\.limit\(20000\)/)
  })

  it(`w app/ i lib/ najwyżej ${MAX_LIMIT_OVER_1000} wywołań .limit(>1000)`, () => {
    const total = [...walk(path.join(root, 'app')), ...walk(path.join(root, 'lib'))].reduce(
      (n, f) => n + over1000(readFileSync(f, 'utf8')),
      0,
    )
    expect(total).toBeLessThanOrEqual(MAX_LIMIT_OVER_1000)
  })

  it('tabele z pieniędzmi: każde zapytanie ma limit albo stronicowanie', () => {
    const byFile = new Map<string, string[]>()
    for (const hit of [...walk(path.join(root, 'app')), ...walk(path.join(root, 'lib'))].flatMap(unboundedMoney)) {
      const file = hit.slice(0, hit.lastIndexOf(':'))
      byFile.set(file, [...(byFile.get(file) ?? []), hit])
    }
    const over = [...byFile].filter(([f, hits]) => hits.length > (BOUNDED_BY_HAND[f]?.[0] ?? 0)).flatMap(([, h]) => h)
    expect(over, over.join('\n')).toEqual([])
  }, 60_000)
})
