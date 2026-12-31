import { describe, expect, it } from 'vitest'
import { createLatestLoader, forKey, type Loaded } from '@/lib/client/latest-request'

/** Serwer, którego odpowiedzi zwalniamy w dowolnej kolejności. */
function harness() {
  const waiting: { key: string; ok: (v: number) => void; fail: (e: Error) => void; signal: AbortSignal }[] = []
  let state: Loaded<number> | null = null
  const loader = createLatestLoader<number>(
    (key, signal) => new Promise((ok, fail) => waiting.push({ key, ok, fail, signal })),
    s => (state = s),
  )
  return { loader, waiting, shown: (key: string) => forKey(state, key) }
}

describe('Panel klienta: przełączanie firmy i miesiąca (UX-03)', () => {
  it('A → B: odpowiedź B przychodzi pierwsza, spóźniona odpowiedź A przepada', async () => {
    const h = harness()
    const a = h.loader.load('A|2026-11')
    const b = h.loader.load('B|2026-11')
    expect(h.waiting[0].signal.aborted).toBe(true)
    h.waiting[1].ok(123)
    expect(await b).toBe(true)
    h.waiting[0].ok(999)
    expect(await a).toBe(false)
    expect(h.shown('B|2026-11')?.data).toBe(123)
    expect(h.shown('A|2026-11')).toBeNull()
  })
  it('A → B → A: liczy się tylko ostatnie zapytanie, także gdy pierwsze A odpowie później', async () => {
    const h = harness()
    const first = h.loader.load('A|2026-11')
    const b = h.loader.load('B|2026-11')
    const last = h.loader.load('A|2026-11')
    h.waiting[2].ok(3)
    h.waiting[1].ok(2)
    h.waiting[0].ok(1)
    expect(await Promise.all([first, b, last])).toEqual([false, false, true])
    expect(h.shown('A|2026-11')?.data).toBe(3)
  })
  it('zanim przyjdą dane nowej firmy, nie ma ani danych, ani błędu poprzedniej', async () => {
    const h = harness()
    const a = h.loader.load('A|2026-11')
    h.waiting[0].fail(new Error('Błąd 503'))
    await a
    expect(h.shown('A|2026-11')?.error).toBe('Błąd 503')
    void h.loader.load('A|2026-12')
    expect(h.shown('A|2026-12')).toBeNull()
  })
})
