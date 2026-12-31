import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

/**
 * Audyt nocny 17.12.2026: trasy, które zmieniają dane, sprawdzają dostęp z `write: true`
 * (rola „Podgląd” nie zapisuje, superadmin tylko po potwierdzonym wejściu do firmy),
 * a id firmy wstawiane do filtra .or() jest sprawdzone (bez wstrzyknięcia warunków PostgREST).
 */
const src = (p: string) => readFileSync(p, 'utf8')

describe('audyt nocny – zapisy z write: true', () => {
  it('A-04: PUT /api/company-modules wymaga write: true', () => {
    const s = src('app/api/company-modules/route.ts')
    const put = s.slice(s.indexOf('export async function PUT'))
    expect(put).toMatch(/requireCompanyAccess\(companyId, \{ write: true \}\)/)
  })

  it('A-05: odpowiedź klienta na pytanie o fakturę KSeF wymaga write: true', () => {
    const s = src('app/api/ksef/inbox/[id]/client-answer/route.ts')
    expect(s).toContain("{ view: 'accounting', write: true }")
  })

  it('A-08: szablony poczty przyjmują tylko bezpieczne id firmy przed filtrem .or()', () => {
    const s = src('app/api/poczta/szablony/route.ts')
    const fn = s.slice(s.indexOf('async function companyOf'), s.indexOf('const out ='))
    expect(fn).toMatch(/\/\^\[A-Za-z0-9_-\]\{1,64\}\$\/\.test\(companyId\)/)
  })
})
