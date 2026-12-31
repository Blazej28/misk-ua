import { describe, expect, it, vi } from 'vitest'

let rows: { email: string; demo_verified_at: string | null }[] = []
vi.mock('@/lib/supabase/server', () => ({
  createServiceRoleClient: () => {
    const q: Record<string, unknown> = {}
    Object.assign(q, {
      from: () => q,
      select: () => q,
      eq: () => q,
      in: () => q,
      or: () => q,
      limit: () => Promise.resolve({ data: rows, error: null }),
    })
    return q
  },
}))
vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => undefined }) }))

import { anyDemoEmail, anyDemoPhone } from '@/lib/demo/guard'

describe('demo blokuje wysyłki tylko na potwierdzony adres (I-01)', () => {
  it('niepotwierdzone konto demo nie blokuje cudzego adresu', async () => {
    rows = [{ email: 'kontrahent@example.com', demo_verified_at: null }]
    expect(await anyDemoEmail(['kontrahent@example.com'])).toBe(false)
    expect(await anyDemoPhone(['+48600100200'])).toBe(false)
  })
  it('potwierdzone konto demo blokuje', async () => {
    rows = [{ email: 'osoba@example.com', demo_verified_at: '2026-12-15T10:00:00Z' }]
    expect(await anyDemoEmail(['osoba@example.com'])).toBe(true)
  })
  it('techniczne konto demo przypięte do prawdziwego blokuje', async () => {
    rows = [{ email: 'demo-abc@demo.misk.work', demo_verified_at: null }]
    expect(await anyDemoEmail(['demo-abc@demo.misk.work'])).toBe(true)
  })
})
