import fs from 'fs'
import path from 'path'
import { describe, expect, it } from 'vitest'

/**
 * Przegląd architektury H-11: każda metoda trasy /api/nimda/** sama sprawdza superadmina
 * (ogólny test tras akceptuje dowolnego strażnika, także samo requireUser).
 */
// requireServiceAccess: superadmin albo obsługa programu MiSK (z 2FA) – tylko trasy rozliczeń, zużycia, kosztów i prowizji biur
const SUPERADMIN = /requireSuperAdmin\(|requireSuperAdminUser\(|requireRealSuperAdmin\(|requireServiceAccess\(/
// celowe wyjątki: metoda i powód
const EXCEPTIONS = new Set([
  'podglad DELETE', // „Zakończ podgląd” – działa z ciasteczka podglądu, kasuje tylko je
])

function routeFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => {
    const p = path.join(dir, e.name)
    return e.isDirectory() ? routeFiles(p) : e.name === 'route.ts' ? [p] : []
  })
}

describe('trasy /api/nimda wymagają superadmina', () => {
  const root = path.resolve(__dirname, '../app/api/nimda')
  const files = routeFiles(root)

  it('są trasy do sprawdzenia', () => expect(files.length).toBeGreaterThan(10))

  it('każda eksportowana metoda woła strażnika superadmina', () => {
    const bad: string[] = []
    for (const f of files) {
      const src = fs.readFileSync(f, 'utf8')
      const rel = path.relative(root, path.dirname(f)).split(path.sep).join('/') || '.'
      const re = /export (?:async )?function (GET|POST|PUT|PATCH|DELETE)\b/g
      const starts = [...src.matchAll(re)]
      starts.forEach((m, i) => {
        const body = src.slice(m.index, starts[i + 1]?.index ?? src.length)
        if (!SUPERADMIN.test(body) && !EXCEPTIONS.has(`${rel} ${m[1]}`)) bad.push(`${rel} ${m[1]}`)
      })
    }
    expect(bad).toEqual([])
  })
})
