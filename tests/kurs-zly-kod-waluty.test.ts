import { describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

// Runda 4: zły kod waluty w GET /api/invoicing/exchange-rate to błąd żądania (400), nie awaria NBP (502).
vi.mock('@/lib/session', () => ({ getRequestUser: async () => ({ id: 'u1' }) }))
const nbp = vi.fn(async () => ({ rate: 4.2 }))
vi.mock('@/lib/invoicing/nbu', () => ({ getNbuRate: (...a: unknown[]) => nbp(...(a as [])) }))

import { GET } from '@/app/api/invoicing/exchange-rate/route'
const call = (q: string) => GET(new NextRequest(`http://localhost/api/invoicing/exchange-rate?${q}`))

describe('kurs NBP – kod waluty', () => {
  it.each(['', 'currency=eur', 'currency=EURO', "currency=E'R"])('%s → 400 bez pytania NBP', async q => {
    nbp.mockClear()
    expect((await call(q)).status).toBe(400)
    expect(nbp).not.toHaveBeenCalled()
  })
  it('EUR → kurs', async () => {
    expect((await call('currency=EUR&date=2026-12-18')).status).toBe(200)
  })
})
