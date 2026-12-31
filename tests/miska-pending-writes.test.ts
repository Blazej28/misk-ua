import { describe, expect, it, vi } from 'vitest'
import { tool } from 'ai'
import { z } from 'zod'
import { describeWrite, needsConfirmation, resultText, WRITE_GUARDS } from '@/lib/si-msk/pending-writes-core'
import { claimPendingWrite, guardWriteTools, runPendingWrite, type PendingWriteRow } from '@/lib/si-msk/pending-writes'
import type { MiskaAssistantAction } from '@/lib/si-msk/assistant-actions-core'

/** Mała atrapa klienta Supabase: zapamiętuje wstawione wiersze i warunkowe update'y. */
function fakeDb() {
  const rows: Record<string, unknown>[] = []
  const calls: { op: string; patch?: unknown; filters: [string, unknown][] }[] = []
  const db = {
    rows,
    calls,
    from() {
      let op = ''
      let patch: unknown
      const filters: [string, unknown][] = []
      const q: Record<string, unknown> = {
        insert(v: Record<string, unknown>) {
          op = 'insert'
          rows.push({ id: '11111111-1111-1111-1111-111111111111', ...v })
          return q
        },
        update(v: unknown) {
          op = 'update'
          patch = v
          return q
        },
        select() {
          return q
        },
        eq(k: string, v: unknown) {
          filters.push([k, v])
          return q
        },
        neq(k: string, v: unknown) {
          filters.push([`!${k}`, v])
          return q
        },
        gt(k: string, v: unknown) {
          filters.push([`>${k}`, v])
          return q
        },
        single: async () => ({ data: rows[rows.length - 1], error: null }),
        maybeSingle: async () => ({ data: null, error: null }),
        then(res: (v: unknown) => unknown) {
          calls.push({ op, patch, filters })
          return Promise.resolve({ data: null, error: null }).then(res)
        },
      }
      return q
    },
  }
  return db
}

const writeTool = (spy: (a: { kto: string }) => unknown) =>
  tool({
    description: 'test',
    inputSchema: z.object({ akcja: z.enum(['lista', 'wstrzymaj']), kto: z.string().max(100) }),
    execute: async a => spy(a),
  })

describe('MiSKa – zapisy dopiero po potwierdzeniu (F-15)', () => {
  it('rozpoznaje zapisy, a odczyty puszcza od razu', () => {
    expect(needsConfirmation('windykacja', { akcja: 'wstrzymaj' })).toBe(true)
    expect(needsConfirmation('windykacja', { akcja: 'stan' })).toBe(false)
    expect(needsConfirmation('pamiec', { akcja: 'lista' })).toBe(false)
    expect(needsConfirmation('pamiec', { akcja: 'zapamietaj' })).toBe(true)
    expect(needsConfirmation('dodaj_nieobecnosc', {})).toBe(true)
    expect(needsConfirmation('szukaj_dokumentow', { q: 'x' })).toBe(false)
    for (const t of ['przypomnienie', 'deleguj_pracownika', 'zapisz_a1', 'przypnij_do_delegacji', 'anomalie'])
      expect(WRITE_GUARDS[t]).toBeTypeOf('function')
  })

  it('pytanie na karcie pokazuje, co zostanie zapisane (bez znaków sterujących)', () => {
    expect(describeWrite('dodaj_nieobecnosc', { kto: 'Marek\u0007', od: '2026-12-21', do: '2027-01-04' })).toBe(
      'Записати відсутність: Marek, 2026-12-21 – 2027-01-04?',
    )
    expect(describeWrite('windykacja', { akcja: 'wstrzymaj', kto: 'Kupcy' })).toContain('Kupcy')
    expect(describeWrite('nieznane', {})).toBe('Зберегти цю зміну?')
  })

  it('wynik dla osoby bez podpowiedzi dla modelu', () => {
    expect(resultText('anomalie', { ok: true, uwaga: 'W czacie jest „Cofnij”.' })).toEqual({
      ok: true,
      text: 'Zapisane.',
    })
    expect(resultText('deleguj_pracownika', { ok: true, zapisano: 'A', uwaga: 'B' }).text).toBe('A\nB')
    expect(resultText('zapisz_a1', { ok: false, blad: 'Zła data' })).toEqual({ ok: false, text: 'Zła data' })
  })

  it('w rozmowie narzędzie zapisujące nic nie robi – tylko przygotowuje zapis i kartę', async () => {
    const spy = vi.fn(() => ({ ok: true }))
    const db = fakeDb()
    const actions: MiskaAssistantAction[] = []
    const tools = guardWriteTools(
      { windykacja: writeTool(spy) },
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      { supabase: db as any, userId: 'u1', companyId: 'c1', channel: 'app', actions },
    )
    const opts = { toolCallId: 't', messages: [] }
    const out = (await tools.windykacja.execute!({ akcja: 'wstrzymaj', kto: 'Kupcy' }, opts)) as Record<string, unknown>
    expect(spy).not.toHaveBeenCalled()
    expect(out.czeka_na_potwierdzenie).toBe(true)
    expect(db.rows[0]).toMatchObject({ user_id: 'u1', company_id: 'c1', tool: 'windykacja', channel: 'app' })
    expect(actions[0]).toMatchObject({ type: 'confirm', op: 'tool-write' })
    // odczyt idzie od razu
    await tools.windykacja.execute!({ akcja: 'lista', kto: '' }, opts)
    expect(spy).toHaveBeenCalledTimes(1)
  })

  it('przejęcie jest jednorazowe i tylko dla właściciela zapisu', async () => {
    const db = fakeDb()
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    expect(await claimPendingWrite(db as any, { id: 'x', userId: 'u1' })).toBeNull()
  })

  it('wykonanie: argumenty sprawdzane schematem, brak narzędzia = brak uprawnień', async () => {
    const spy = vi.fn(() => ({ ok: true, zapisano: 'Wstrzymane' }))
    const db = fakeDb()
    const row: PendingWriteRow = {
      id: 'p1',
      user_id: 'u1',
      company_id: 'c1',
      channel: 'app',
      tool: 'windykacja',
      args: { akcja: 'wstrzymaj', kto: 'Kupcy' },
      question: '?',
      status: 'running',
      expires_at: '',
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    expect(await runPendingWrite(db as any, row, { windykacja: writeTool(spy) })).toEqual({
      ok: true,
      text: 'Wstrzymane',
    })
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    expect((await runPendingWrite(db as any, row, {})).ok).toBe(false)
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const bad = await runPendingWrite(
      db as any,
      { ...row, args: { akcja: 'usun_wszystko' } },
      { windykacja: writeTool(spy) },
    )
    expect(bad.ok).toBe(false)
    expect(spy).toHaveBeenCalledTimes(1)
  })
})
