import { describe, expect, it } from 'vitest'
import { chunks, fetchAll } from '@/lib/supabase/fetch-all'

const table = Array.from({ length: 2500 }, (_, i) => ({ id: i }))
const page = (from: number, to: number) => Promise.resolve({ data: table.slice(from, to + 1), error: null })

describe('fetchAll – wszystkie wiersze ponad limit 1000', () => {
  it('składa strony do końca', async () => {
    const rows = await fetchAll(page)
    expect(rows).toHaveLength(2500)
    expect(rows[2499]).toEqual({ id: 2499 })
  })
  it('błąd bazy przerywa z kodem błędu', async () => {
    await expect(
      fetchAll(() => Promise.resolve({ data: null, error: { message: 'relation does not exist', code: '42P01' } })),
    ).rejects.toMatchObject({ code: '42P01' })
  })
  it('limit bezpieczeństwa zamiast cichego ucięcia', async () => {
    await expect(fetchAll(page, { max: 1500 })).rejects.toThrow(/Zbyt wiele/)
  })
  it('chunks dzieli listę identyfikatorów', () => {
    expect(chunks([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]])
  })
})
