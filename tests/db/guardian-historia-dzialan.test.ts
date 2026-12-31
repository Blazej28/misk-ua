import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type pg from 'pg'
import { DB_URL, pool, seedCompany } from './helpers'

// historii działań nie można usunąć ani zmienić pojedynczo (migracja 374);
// „Wyczyść historię sprzed dnia” działa funkcją misk_clear_activity_history i zostawia ślad.

describe.skipIf(!DB_URL)('historia działań firmy', () => {
  let db: pg.Pool
  beforeAll(() => {
    db = pool(2)
  })
  afterAll(() => db?.end())

  const logRow = (companyId: string, created = 'now()') =>
    db.query<{ id: string }>(
      `insert into company_activity_log (company_id, actor, op_id, table_name, action, record_label, old_data, created_at)
       values ($1, 'u-1', 'op-' || gen_random_uuid(), 'sales_invoices', 'UPDATE', 'Faktura', '{"a":1}', ${created}) returning id`,
      [companyId],
    )
  const removeAll = (companyId: string) =>
    db.query('DELETE FROM company_activity_log WHERE company_id = $1', [companyId])

  it('usunięcie i zmiana treści wpisu są zablokowane; oznaczenie cofnięcia działa', async () => {
    const { companyId } = await seedCompany(db)
    const { rows } = await logRow(companyId)
    await expect(removeAll(companyId)).rejects.toThrow(/nie można usuwać/)
    await expect(
      db.query(`update company_activity_log set old_data = '{"a":2}' where id = $1`, [rows[0].id]),
    ).rejects.toThrow(/nie można zmieniać/)
    const undo = await db.query("update company_activity_log set undone_at = now(), undone_by = 'u-2' where id = $1", [
      rows[0].id,
    ])
    expect(undo.rowCount).toBe(1)
  })

  it('„Wyczyść historię sprzed dnia” usuwa starsze wpisy i zapisuje ślad', async () => {
    const { companyId } = await seedCompany(db)
    await logRow(companyId, "now() - interval '400 days'")
    await logRow(companyId)
    const r = await db.query("select misk_clear_activity_history($1, now() - interval '30 days', $2, $3) as n", [
      companyId,
      'owner-1',
      'Wyczyszczono historię sprzed 2025-11-16',
    ])
    expect(r.rows[0].n).toBe(1)
    const left = await db.query(
      'select actor, record_label from company_activity_log where company_id = $1 order by id',
      [companyId],
    )
    expect(left.rows).toHaveLength(2)
    expect(left.rows[1]).toMatchObject({ actor: 'owner-1', record_label: 'Wyczyszczono historię sprzed 2025-11-16' })
    // po funkcji blokada działa dalej
    await expect(removeAll(companyId)).rejects.toThrow(/nie można usuwać/)
  })
})
