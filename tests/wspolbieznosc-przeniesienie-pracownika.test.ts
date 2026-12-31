import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Audyt runda 5 (R5-RACE-02): równoległe przeniesienia tego samego pracownika zostawiały go
 * na kilku budowach naraz (w labie 9 z 10 pracowników). Migracja 450 pozwala na jedno otwarte
 * przypisanie, a przeniesienie, które przegra wyścig (23505), jest ponawiane.
 */
const calls = { insert: 0 }
let insertErrors: ({ code: string; message: string } | null)[] = []

function chain(result: unknown) {
  const c: Record<string, unknown> = {}
  for (const m of ['select', 'eq', 'in', 'is', 'delete', 'update', 'order', 'maybeSingle']) c[m] = () => c
  c.then = (res: (v: unknown) => unknown) => Promise.resolve(result).then(res)
  return c
}

vi.mock('@/lib/supabase/server', () => ({
  createServiceRoleClient: () => ({
    from: () => {
      const c = chain({ data: [], error: null })
      c.insert = () => {
        calls.insert++
        return chain({ error: insertErrors.shift() ?? null })
      }
      return c
    },
  }),
}))
vi.mock('@/lib/documents/store', () => ({ insertDocuments: vi.fn() }))

import { moveWorker } from '@/lib/site-workers/service'

beforeEach(() => {
  calls.insert = 0
  insertErrors = []
})

describe('przeniesienie pracownika – równoległe kliknięcia', () => {
  it('przegrany wyścig (drugie otwarte przypisanie) jest ponawiany', async () => {
    insertErrors = [{ code: '23505', message: 'duplicate key uq_site_worker_open_assignment' }]
    await expect(moveWorker('f1', ['w1'], 'p1', 'u1')).resolves.toBeUndefined()
    expect(calls.insert).toBe(2)
  })

  it('ciągły konflikt kończy się zrozumiałym błędem, bez pętli', async () => {
    insertErrors = Array.from({ length: 10 }, () => ({ code: '23505', message: 'duplicate key' }))
    await expect(moveWorker('f1', ['w1'], 'p1', 'u1')).rejects.toThrow('spróbuj ponownie')
    expect(calls.insert).toBe(5)
  })

  it('inny błąd bazy nie jest ponawiany', async () => {
    insertErrors = [{ code: '23503', message: 'foreign key' }]
    await expect(moveWorker('f1', ['w1'], 'p1', 'u1')).rejects.toThrow()
    expect(calls.insert).toBe(1)
  })
})
