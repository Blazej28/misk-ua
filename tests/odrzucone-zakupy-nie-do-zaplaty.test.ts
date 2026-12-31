import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

/**
 * Faktura zgłoszona jako „To nie moja faktura” albo odrzucona nie jest do zapłaty: żadne miejsce, które mówi
 * „zapłać” albo liczy przyszłe wydatki, nie może jej pokazać (np. przypominać o przelewie do oszusta).
 */
const FILES = [
  'lib/invoicing/purchase-due.ts',
  'app/api/kalendarz-panel/route.ts',
  'lib/si-msk/assistant-agenda.ts',
  'lib/si-msk/cash-forecast.ts',
  'lib/si-msk/context.ts',
  'app/api/client/cash-gap/route.ts',
  'lib/gl/fx-valuation-server.ts',
  'lib/invoicing/projects.ts',
  'lib/invoicing/project-budget.ts',
  'lib/si-msk/modules.ts',
]

describe('odrzucone zakupy', () => {
  it.each(FILES)('%s pomija ukryte i odrzucone', file => {
    const src = readFileSync(file, 'utf8')
    const purchases = src
      .split(".from('ksef_imported_invoices')")
      .slice(1)
      .map(q => q.slice(0, 700))
      .filter(q => q.includes("'Subject2'") || file.includes('fx-valuation'))
      .filter(q => !/head: true/.test(q.slice(0, 200)))
    expect(purchases.length).toBeGreaterThan(0)
    for (const q of purchases) expect(q).toContain("'(hidden,rejected)'")
  })
})
