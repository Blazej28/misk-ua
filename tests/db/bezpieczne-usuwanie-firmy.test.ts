import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type pg from 'pg'
import { DB_URL, pool, uid } from './helpers'

// migracja 415: firmy nie da się usunąć bezpośrednio (kaskada skasowałaby księgi i wystawione faktury),
// trwale tylko misk_purge_company po miękkim usunięciu i terminie przechowywania; historia decyzji tylko dopisywana.

describe.skipIf(!DB_URL)('bezpieczne usuwanie firmy', () => {
  let db: pg.Pool
  beforeAll(() => {
    db = pool(2)
  })
  afterAll(() => db?.end())

  /** Firma „starsza” (2 dni) z właścicielem i wystawioną fakturą. */
  const oldCompany = async () => {
    const companyId = uid('co')
    const nip = String(Math.floor(1e9 + Math.random() * 8e9))
    await db.query(
      `insert into companies (id, name, nip, created_at)
       values ($1, 'Stara firma', $2, now() - interval '2 days')`,
      [companyId, nip],
    )
    const userId = uid('u')
    await db.query('insert into users (id, email, name) values ($1, $2, $3)', [userId, `${userId}@example.test`, 'T'])
    await db.query("insert into company_users (id, user_id, company_id, role) values ($1, $2, $3, 'company_owner')", [
      uid('cu'),
      userId,
      companyId,
    ])
    await db.query(
      `insert into sales_invoices (company_id, net_total, vat_total, gross_total, status, kind, number, ksef_status, issue_date)
       values ($1, 100, 23, 123, 'issued', 'VAT', 'F/1/2026', 'not_sent', '2026-12-01')`,
      [companyId],
    )
    return { companyId, nip, userId }
  }
  const invoices = async (companyId: string) =>
    (await db.query('select count(*)::int as n from sales_invoices where company_id = $1', [companyId])).rows[0].n
  const purge = (companyId: string, confirm: string, reason: string | null = null) =>
    db.query('select misk_purge_company($1, $2, $3, $4, $5) as r', [companyId, 'sa-1', 'Superadmin', confirm, reason])

  it('zwykłe DELETE firmy (np. skrypt) jest blokowane i dane zostają', async () => {
    const { companyId } = await oldCompany()
    await expect(db.query('delete from companies where id = $1', [companyId])).rejects.toThrow(
      /nie można usunąć bezpośrednio/,
    )
    // także po usunięciu osób z firmy
    await db.query('delete from company_users where company_id = $1', [companyId])
    await expect(db.query('delete from companies where id = $1', [companyId])).rejects.toThrow(/bezpośrednio/)
    expect(await invoices(companyId)).toBe(1)
  })

  it('TRUNCATE tabeli firm jest blokowane', async () => {
    await expect(db.query('truncate companies cascade')).rejects.toThrow(/TRUNCATE/)
  })

  it('firma demo i wycofanie świeżo zakładanej firmy (bez osób) działają jak dotąd', async () => {
    const demo = uid('co')
    await db.query(
      "insert into companies (id, name, is_demo, created_at) values ($1, 'Demo', true, now() - interval '9 days')",
      [demo],
    )
    expect((await db.query('delete from companies where id = $1', [demo])).rowCount).toBe(1)
    const fresh = uid('co')
    await db.query("insert into companies (id, name) values ($1, 'Nowa')", [fresh])
    expect((await db.query('delete from companies where id = $1', [fresh])).rowCount).toBe(1)
  })

  it('miękkie usunięcie i przywrócenie: dane nietknięte, NIP znowu aktywny', async () => {
    const { companyId, nip } = await oldCompany()
    await db.query(
      "update companies set deleted_at = now(), deleted_by = 'u-x', deleted_reason = 'test', retain_until = now() + interval '30 days' where id = $1",
      [companyId],
    )
    // NIP usuniętej firmy wolny dla nowej rejestracji (indeks tylko dla aktywnych)
    const other = uid('co')
    await db.query("insert into companies (id, name, nip) values ($1, 'Ktoś inny', $2)", [other, nip])
    // przywrócenie przy zajętym NIP – baza nie pozwala na dwie aktywne firmy z jednym NIP
    await expect(db.query('update companies set deleted_at = null where id = $1', [companyId])).rejects.toThrow(
      /companies_nip_active_unique|duplicate/,
    )
    await db.query('delete from companies where id = $1', [other]) // świeża, bez osób
    await db.query(
      'update companies set deleted_at = null, deleted_by = null, deleted_reason = null, retain_until = null where id = $1',
      [companyId],
    )
    expect(await invoices(companyId)).toBe(1)
  })

  it('misk_purge_company: tylko po miękkim usunięciu, po terminie, ze zgodnym NIP i powodem przy księgach', async () => {
    const { companyId, nip } = await oldCompany()
    await expect(purge(companyId, nip)).rejects.toThrow(/Najpierw usuń firmę miękko/)
    await db.query("update companies set deleted_at = now(), retain_until = now() + interval '30 days' where id = $1", [
      companyId,
    ])
    await expect(purge(companyId, nip)).rejects.toThrow(/Termin przechowywania/)
    await db.query("update companies set retain_until = now() - interval '1 day' where id = $1", [companyId])
    await expect(purge(companyId, '1234567890')).rejects.toThrow(/nie zgadza się/)
    await expect(purge(companyId, nip)).rejects.toThrow(/okresie przechowywania/)
    expect(await invoices(companyId)).toBe(1)
    const { rows } = await purge(companyId, nip, 'Polecenie administratora danych z dnia 16.12.2026')
    expect(rows[0].r.purged).toBe(companyId)
    expect(await invoices(companyId)).toBe(0)
    const ev = await db.query("select details from company_admin_events where company_id = $1 and action = 'purged'", [
      companyId,
    ])
    expect(ev.rows).toHaveLength(1)
    expect(ev.rows[0].details.legal_hold_reason).toMatch(/Polecenie/)
    // po funkcji blokada działa dalej
    const next = await oldCompany()
    await expect(db.query('delete from companies where id = $1', [next.companyId])).rejects.toThrow(/bezpośrednio/)
  })

  it('trwałe usunięcie czyści też tabele bez klucza obcego; zostają tylko zapisy rozliczalności (migracja 475)', async () => {
    const { companyId, nip } = await oldCompany()
    const other = await oldCompany()
    for (const id of [companyId, other.companyId])
      await db.query(
        `insert into company_activity_log (company_id, actor, op_id, table_name, action) values ($1, 'u', 'op', 'documents', 'INSERT')`,
        [id],
      )
    for (const id of [companyId, other.companyId])
      await db.query(
        `insert into gl_audit_log (company_id, table_name, op, actor) values ($1, 'gl_entries', 'INSERT', 'u')`,
        [id],
      )
    await expect(db.query('delete from gl_audit_log where company_id = $1', [companyId])).rejects.toThrow()
    await expect(db.query('select misk_purge_company_rest($1)', [other.companyId])).rejects.toThrow(/Tylko w trakcie/)
    await db.query("update companies set deleted_at = now(), retain_until = now() - interval '1 day' where id = $1", [
      companyId,
    ])
    await purge(companyId, nip, 'Polecenie administratora danych z dnia 21.12.2026')
    const { rows: tables } = await db.query(
      `select c.relname as t from pg_class c join pg_namespace n on n.oid = c.relnamespace and n.nspname = 'public'
       join pg_attribute a on a.attrelid = c.oid and a.attname = 'company_id' and not a.attisdropped where c.relkind = 'r'`,
    )
    const left: string[] = []
    for (const { t } of tables)
      if ((await db.query(`select 1 from public."${t}" where company_id::text = $1 limit 1`, [companyId])).rowCount)
        left.push(t)
    expect(left).toEqual(['company_admin_events'])
    // druga firma nietknięta
    for (const t of ['company_activity_log', 'gl_audit_log'])
      expect((await db.query(`select 1 from ${t} where company_id = $1`, [other.companyId])).rowCount).toBeGreaterThan(
        0,
      )
  })

  it('firmy MiSK (platforma) nie usuwa nawet funkcja', async () => {
    const { companyId, nip } = await oldCompany()
    await db.query(
      "update companies set is_platform = true, deleted_at = now(), retain_until = now() - interval '1 day' where id = $1",
      [companyId],
    )
    await expect(purge(companyId, nip, 'powód dłuższy niż dziesięć')).rejects.toThrow(/Firmy MiSK/)
  })

  it('historii decyzji o firmach nie można zmienić ani usunąć', async () => {
    const { rows } = await db.query(
      "insert into company_admin_events (company_id, action, actor_id) values ($1, 'deleted', 'u') returning id",
      [uid('co')],
    )
    await expect(
      db.query("update company_admin_events set action = 'restored' where id = $1", [rows[0].id]),
    ).rejects.toThrow(/nie można zmieniać/)
    await expect(db.query('delete from company_admin_events where id = $1', [rows[0].id])).rejects.toThrow(
      /nie można zmieniać/,
    )
  })

  it('funkcji trwałego usuwania nie wywoła rola anon ani authenticated', async () => {
    const { rows } = await db.query(
      `select has_function_privilege('anon', 'misk_purge_company(text,text,text,text,text)', 'execute') as a,
              has_function_privilege('authenticated', 'misk_purge_company(text,text,text,text,text)', 'execute') as b`,
    )
    expect(rows[0]).toEqual({ a: false, b: false })
  })
})
