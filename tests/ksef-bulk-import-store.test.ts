import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('sonner', () => ({ toast: { success: vi.fn(), warning: vi.fn(), error: vi.fn(), info: vi.fn() } }))

const chunk = (from: string, to: string) => ({ from, to, status: 'waiting' as const })

describe('import KSeF w tle (bulk-import-store)', () => {
  beforeEach(() => {
    vi.resetModules()
  })

  it('pobiera wszystkie okresy niezależnie od okna i sumuje nowe faktury', async () => {
    const calls: string[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_u: string, init: any) => {
        const b = JSON.parse(init.body)
        calls.push(b.date_from)
        return { json: async () => ({ status: 'ok', created: 5, fetched: 7 }) }
      }),
    )
    const s = await import('@/lib/ksef/bulk-import-store')
    await s.startBulk('c1', 'Firma', [chunk('2026-02-01', '2026-04-30'), chunk('2026-05-01', '2026-07-31')])
    expect(calls).toEqual(['2026-02-01', '2026-05-01'])
  })

  it('„Wznów” pobiera tylko okresy, których jeszcze nie ma', async () => {
    let n = 0
    const calls: string[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_u: string, init: any) => {
        const b = JSON.parse(init.body)
        calls.push(b.date_from)
        n++
        return {
          json: async () =>
            n === 2 ? { status: 'error', message: 'chwilowy błąd' } : { status: 'ok', created: 1, fetched: 1 },
        }
      }),
    )
    const s = await import('@/lib/ksef/bulk-import-store')
    await s.startBulk('c1', 'Firma', [chunk('2026-02-01', '2026-04-30'), chunk('2026-05-01', '2026-07-31')])
    expect(calls).toEqual(['2026-02-01', '2026-05-01'])
    s.resumeBulk()
    await vi.waitFor(() => expect(calls).toEqual(['2026-02-01', '2026-05-01', '2026-05-01']))
  })

  it('nie startuje drugiego importu, gdy pierwszy trwa', async () => {
    let release!: () => void
    const gate = new Promise<void>(r => (release = r))
    const fetchMock = vi.fn(async () => {
      await gate
      return { json: async () => ({ status: 'ok', created: 0, fetched: 0 }) }
    })
    vi.stubGlobal('fetch', fetchMock)
    const s = await import('@/lib/ksef/bulk-import-store')
    const first = s.startBulk('c1', 'A', [chunk('2026-02-01', '2026-04-30')])
    await s.startBulk('c2', 'B', [chunk('2026-02-01', '2026-04-30')])
    release()
    await first
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})
