import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type pg from 'pg'
import { DB_URL, pool, seedCompany } from './helpers'

// (migracja 446, audyt ST-CON-007): zamknięcie i otwarcie miesiąca w jednej transakcji –
// month_closings, potwierdzenie starych zmian i status listy miesięcy razem; dwa równoległe zamknięcia nie psują stanu.

describe.skipIf(!DB_URL)('misk_close_month / misk_reopen_month', () => {
  let db: pg.Pool
  beforeAll(() => {
    db = pool(4)
  })
  afterAll(() => db?.end())

  const close = (c: string, u: string, m = '2026-11') =>
    db.query<{ r: { id: string; status: string; closed_by: string } }>(
      `select public.misk_close_month($1, $2, $3, '{"vat":1}'::jsonb, '{"a":{"vat":1}}'::jsonb) as r`,
      [c, m, u],
    )
  const checklist = async (c: string) =>
    (
      await db.query<{ s: string }>(
        "select month_status as s from monthly_checklists where company_id = $1 and month = '2026-11'",
        [c],
      )
    ).rows[0]?.s

  it('zamknięcie: wiersz, stare zmiany potwierdzone, lista miesięcy „zamknięty”; otwarcie cofa status', async () => {
    const { companyId, userId } = await seedCompany(db)
    await db.query(
      "insert into monthly_checklists (company_id, month, month_status) values ($1, '2026-11', 'w_trakcie_ksiegowania')",
      [companyId],
    )
    const first = (await close(companyId, userId)).rows[0].r
    expect(first.status).toBe('closed')
    expect(await checklist(companyId)).toBe('miesiac_zamkniety')

    const reopened = await db.query<{ r: { status: string } | null }>(
      "select public.misk_reopen_month($1, '2026-11', $2) as r",
      [companyId, userId],
    )
    expect(reopened.rows[0].r?.status).toBe('reopened')
    expect(await checklist(companyId)).toBe('w_trakcie_ksiegowania')

    const none = await db.query("select public.misk_reopen_month($1, '2030-01', $2) as r", [companyId, userId])
    expect(none.rows[0].r).toBeNull()
  })

  it('równoległe zamknięcia: jeden wiersz, spójna lista miesięcy', async () => {
    const { companyId, userId } = await seedCompany(db)
    await db.query(
      "insert into monthly_checklists (company_id, month, month_status) values ($1, '2026-11', 'rozliczenie_gotowe')",
      [companyId],
    )
    await Promise.all([close(companyId, userId), close(companyId, `${userId}-2`), close(companyId, userId)])
    const { rows } = await db.query<{ n: number; status: string }>(
      "select count(*)::int as n, max(status) as status from month_closings where company_id = $1 and month = '2026-11'",
      [companyId],
    )
    expect(rows[0]).toEqual({ n: 1, status: 'closed' })
    expect(await checklist(companyId)).toBe('miesiac_zamkniety')
  })

  it('błędny miesiąc = błąd i brak zmian', async () => {
    const { companyId, userId } = await seedCompany(db)
    await expect(close(companyId, userId, '2026-1')).rejects.toThrow(/invalid month/)
    const { rows } = await db.query('select count(*)::int as n from month_closings where company_id = $1', [companyId])
    expect(rows[0].n).toBe(0)
  })

  it('anon i authenticated nie mogą wywołać funkcji', async () => {
    const { rows } = await db.query<{ a: boolean; u: boolean }>(
      `select has_function_privilege('anon', 'public.misk_close_month(text,text,text,jsonb,jsonb)', 'execute') as a,
              has_function_privilege('authenticated', 'public.misk_reopen_month(text,text,text)', 'execute') as u`,
    )
    expect(rows[0]).toEqual({ a: false, u: false })
  })
})
