import fs from 'fs'
import path from 'path'
import { describe, expect, it } from 'vitest'

/**
 * Przegląd architektury A1-03: guardCompany bez uprawnienia i obszaru sprawdza domyślnie obszar „Faktury”.
 * Poza /api/invoicing trasa musi podać uprawnienie albo obszar wprost, żeby inny moduł nie dziedziczył po cichu
 * zasad faktur.
 */
function routeFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => {
    const p = path.join(dir, e.name)
    return e.isDirectory() ? routeFiles(p) : /\.ts$/.test(e.name) ? [p] : []
  })
}

describe('guardCompany poza fakturami z jawnym obszarem', () => {
  it('każde wywołanie podaje uprawnienie albo obszar', () => {
    const root = path.resolve(__dirname, '../app/api')
    const bad: string[] = []
    for (const f of routeFiles(root)) {
      const rel = path.relative(root, f).split(path.sep).join('/')
      if (rel.startsWith('invoicing/')) continue
      const src = fs.readFileSync(f, 'utf8')
      for (const m of src.matchAll(/guardCompany\(([^()]*(?:\([^()]*\)[^()]*)*)\)/g)) {
        if (!m[1].includes(',')) bad.push(`${rel}: ${m[0]}`)
      }
    }
    expect(bad).toEqual([])
  })
})
