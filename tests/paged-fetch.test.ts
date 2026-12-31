import { describe, expect, it } from 'vitest'
import { DB_MAX_ROWS, pagedFetch } from '@/lib/supabase/paged-fetch'

type Row = { id: number; day: string; ref?: string }
/** Udaje PostgREST z limitem 1000 wierszy, sortowaniem i filtrem in.(…). */
function fakeDb(rows: Row[], opts: { noId?: boolean } = {}) {
  const calls: URL[] = []
  const next = (async (input: RequestInfo | URL) => {
    const u = new URL(String(input))
    calls.push(u)
    if (opts.noId && (u.searchParams.get('order') ?? '').includes('id'))
      return Response.json({ code: '42703', message: 'column t.id does not exist' }, { status: 400 })
    const inF = u.searchParams.get('ref')
    const set = inF ? new Set(inF.slice(4, -1).split(',')) : null
    const all = rows.filter(r => !set || set.has(r.ref!))
    const from = Number(u.searchParams.get('offset') ?? 0)
    const lim = Math.min(DB_MAX_ROWS, Number(u.searchParams.get('limit') ?? Infinity))
    const part = all.slice(from, from + lim)
    return Response.json(part, {
      headers: { 'content-range': part.length ? `${from}-${from + part.length - 1}/*` : '*/*' },
    })
  }) as typeof fetch
  return { calls, next }
}
const make = (n: number): Row[] =>
  Array.from({ length: n }, (_, i) => ({ id: i + 1, day: '2026-11-01', ref: `r${i + 1}` }))
const get = async (url: string, next: typeof fetch, init?: RequestInit) =>
  (await (await pagedFetch(`http://db/rest/v1/t?${url}`, init, next)).json()) as Row[]

describe('wyniki ponad 1000 wierszy (MISK-SEC-102)', () => {
  it('1001 i 2000 wierszy przychodzi w całości, bez powtórek', async () => {
    for (const n of [1001, 2000, 2500]) {
      const { next } = fakeDb(make(n))
      const rows = await get('select=*&order=day.asc&limit=20000', next)
      expect(rows).toHaveLength(n)
      expect(new Set(rows.map(r => r.id)).size).toBe(n)
    }
  })

  it('bez limitu też wszystko, a kolejność ma dołożone id', async () => {
    const { next, calls } = fakeDb(make(1500))
    expect(await get('select=*&order=day.desc', next)).toHaveLength(1500)
    expect(calls.at(-1)!.searchParams.get('order')).toBe('day.desc,id.asc')
  })

  it('limit z kodu jest zachowany', async () => {
    const big = fakeDb(make(3000))
    expect(await get('select=*&limit=1200', big.next)).toHaveLength(1200)
    const small = fakeDb(make(3000))
    expect(await get('select=*&limit=200', small.next)).toHaveLength(200)
    expect(small.calls).toHaveLength(1)
  })

  it('mały wynik, zapis i pojedynczy wiersz: jedno zapytanie', async () => {
    const db = fakeDb(make(10))
    await get('select=*', db.next)
    await pagedFetch('http://db/rest/v1/t', { method: 'POST', body: '{}' }, db.next)
    await pagedFetch(
      'http://db/rest/v1/t?select=*',
      { headers: { accept: 'application/vnd.pgrst.object+json' } },
      fakeDb(make(1500)).next,
    )
    expect(db.calls).toHaveLength(2)
  })

  it('tabela bez kolumny id: kolejność z zapytania', async () => {
    const { next } = fakeDb(make(1100), { noId: true })
    expect(await get('select=*&order=day.asc', next)).toHaveLength(1100)
  })

  it('długi filtr .in(…) idzie w porcjach i zachowuje sortowanie', async () => {
    const rows = make(1500)
    const { next, calls } = fakeDb(rows)
    const ids = rows.map(r => r.ref!).reverse()
    const got = await get(`select=*&order=id.asc&ref=${encodeURIComponent(`in.(${ids.join(',')})`)}`, next)
    expect(got.map(r => r.id)).toEqual(rows.map(r => r.id))
    expect(calls).toHaveLength(15)
  })

  it('błąd na dalszej stronie nie zamienia się w niepełny wynik', async () => {
    const { next } = fakeDb(make(2500))
    let n = 0
    const flaky = (async (i: RequestInfo | URL, o?: RequestInit) =>
      ++n === 3 ? Response.json({ message: 'timeout' }, { status: 500 }) : next(i, o)) as typeof fetch
    expect((await pagedFetch('http://db/rest/v1/t?select=*', undefined, flaky)).status).toBe(500)
  })
})
