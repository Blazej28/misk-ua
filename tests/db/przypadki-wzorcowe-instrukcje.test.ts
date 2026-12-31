import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type pg from 'pg'
import { randomUUID } from 'node:crypto'
import { DB_URL, pool } from './helpers'

// Silnik uczenia, etap E (migracja 408): przypadki wzorcowe, przebiegi testów, instrukcje AI – reguły w bazie.
// Do tego test wycieku: tabele silnika uczenia (404–408) są niedostępne dla ról anon i authenticated.
describe.skipIf(!DB_URL)('przypadki wzorcowe, testy i instrukcje AI', () => {
  let db: pg.Pool
  beforeAll(() => {
    db = pool(2)
  })
  afterAll(() => db?.end())

  const run = async (failed: number, passed = 1) =>
    (
      await db.query(
        "insert into accounting_eval_runs (kind, cases, passed, failed, created_by) values ('regresja', $1, $2, $3, 'admin') returning id",
        [passed + failed, passed, failed],
      )
    ).rows[0].id as string

  it('przypadek wzorcowy: bez zmian treści i bez usuwania, tylko jednorazowe wycofanie z powodem', async () => {
    const { rows } = await db.query(
      "insert into accounting_reference_cases (area, title, created_by) values ('ryczalt', 'Próg najmu', 'admin') returning id",
    )
    const id = rows[0].id
    await expect(
      db.query("update accounting_reference_cases set title = 'Inny tytuł' where id = $1", [id]),
    ).rejects.toThrow(/wycofanie wymaga|nie zmienia/)
    await expect(db.query('delete from accounting_reference_cases where id = $1', [id])).rejects.toThrow(/nie usuwa/)
    await expect(
      db.query(
        "update accounting_reference_cases set withdrawn_at = now(), withdrawn_by = 'a', withdraw_reason = 'stare', title = 'x' where id = $1",
        [id],
      ),
    ).rejects.toThrow(/nie zmienia/)
    await db.query(
      "update accounting_reference_cases set withdrawn_at = now(), withdrawn_by = 'a', withdraw_reason = 'przepis zmieniony' where id = $1",
      [id],
    )
    await expect(
      db.query(
        "update accounting_reference_cases set withdrawn_at = now(), withdrawn_by = 'b', withdraw_reason = 'jeszcze raz' where id = $1",
        [id],
      ),
    ).rejects.toThrow(/już wycofany/)
  })

  it('przebieg testów: suma się zgadza i nie da się go zmienić', async () => {
    await expect(
      db.query(
        "insert into accounting_eval_runs (kind, cases, passed, failed, created_by) values ('regresja', 3, 1, 1, 'a')",
      ),
    ).rejects.toThrow(/sum_check/)
    const id = await run(0)
    await expect(db.query('update accounting_eval_runs set failed = 0 where id = $1', [id])).rejects.toThrow()
  })

  it('instrukcja AI: kolejne wersje, aktywacja przez inną osobę po regresji bez błędów, potem wycofanie', async () => {
    const area = `test-${randomUUID().slice(0, 8)}`
    const add = async () =>
      (
        await db.query(
          "insert into accounting_ai_instructions (area, version, text, reason, created_by) values ($1, 0, 'Zawsze pytaj o rodzaj pojazdu', 'nowa zasada', 'autor@x') returning id, version",
          [area],
        )
      ).rows[0] as { id: string; version: number }
    const v1 = await add()
    const ev = (id: string, action: string, actor: string, runId: string | null) =>
      db.query(
        "insert into accounting_ai_instruction_events (instruction_id, action, actor, eval_run_id, justification) values ($1, $2, $3, $4, 'uzasadnienie')",
        [id, action, actor, runId],
      )
    const bad = await run(1)
    await expect(ev(v1.id, 'aktywacja', 'Anna Nowak', bad)).rejects.toThrow(/regresji bez błędów/)
    const good = await run(0)
    await expect(ev(v1.id, 'aktywacja', 'autor@x', good)).rejects.toThrow(/inna osoba/)
    await ev(v1.id, 'aktywacja', 'Anna Nowak', good)
    const v2 = await add()
    expect(v2.version).toBe(v1.version + 1)
    let active = await db.query('select version from accounting_ai_instructions_active where area = $1', [area])
    expect(active.rows[0].version).toBe(v1.version)
    // regresja sprzed utworzenia wersji 2 nie wystarcza
    await expect(ev(v2.id, 'aktywacja', 'Anna Nowak', good)).rejects.toThrow(/po utworzeniu wersji/)
    await ev(v2.id, 'aktywacja', 'Anna Nowak', await run(0))
    active = await db.query('select version from accounting_ai_instructions_active where area = $1', [area])
    expect(active.rows[0].version).toBe(v2.version)
    await ev(v2.id, 'wycofanie', 'admin', null)
    await expect(ev(v2.id, 'aktywacja', 'Anna Nowak', await run(0))).rejects.toThrow(/wycofanej/)
    active = await db.query('select version from accounting_ai_instructions_active where area = $1', [area])
    expect(active.rows[0].version).toBe(v1.version)
  })

  it('wyciek: role anon i authenticated nie czytają tabel silnika uczenia', async () => {
    const tables = [
      'accounting_decisions',
      'accounting_decision_outcomes',
      'accounting_knowledge',
      'accounting_knowledge_events',
      'accounting_conflict_events',
      'accounting_intel_access_log',
      'accounting_reference_cases',
      'accounting_eval_runs',
      'accounting_ai_instructions',
      'accounting_ai_instruction_events',
      'accounting_ai_instructions_active',
    ]
    const c = await db.connect()
    try {
      for (const role of ['anon', 'authenticated'])
        for (const t of tables) {
          await c.query('begin')
          await c.query(`set local role ${role}`)
          await expect(c.query(`select 1 from public.${t} limit 1`)).rejects.toThrow(/permission denied/)
          await c.query('rollback')
        }
    } finally {
      await c.query('rollback').catch(() => {})
      c.release()
    }
  })
})
