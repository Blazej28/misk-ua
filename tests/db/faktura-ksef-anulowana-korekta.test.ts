import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type pg from 'pg'
import { DB_URL, pool, seedCompany, uid } from './helpers'

// migracja 441 (audyt 17.12.2026, B-03): faktury w KSeF nie da się anulować, usunąć ani zmienić (także anulowanej),
// anulowana faktura zostaje bez zmian, a faktury z korektą nie da się usunąć (korekta nie traci powiązania).
// Szkice, kaskada przy usunięciu firmy i zwykłe zmiany (status KSeF, przypomnienia) działają jak dotąd.

describe.skipIf(!DB_URL)('faktura w KSeF, anulowana i z korektą', () => {
  let db: pg.Pool
  beforeAll(() => {
    db = pool(2)
  })
  afterAll(() => db?.end())

  const invoice = async (companyId: string, extra: Record<string, unknown> = {}) => {
    const cols = { status: 'issued', kind: 'VAT', number: uid('F'), ksef_status: 'not_sent', ...extra }
    const keys = Object.keys(cols)
    const { rows } = await db.query<{ id: string }>(
      `insert into sales_invoices (company_id, net_total, vat_total, gross_total, ${keys.join(', ')})
       values ($1, 100, 23, 123, ${keys.map((_, i) => `$${i + 2}`).join(', ')}) returning id`,
      [companyId, ...Object.values(cols)],
    )
    return rows[0].id
  }
  const cancel = (id: string) => db.query("update sales_invoices set status = 'cancelled' where id = $1", [id])
  const remove = (id: string) => db.query('delete from sales_invoices where id = $1', [id])

  it('B-03a: faktury przyjętej przez KSeF (albo w trakcie wysyłki) nie da się anulować w bazie', async () => {
    const { companyId } = await seedCompany(db)
    const accepted = await invoice(companyId, { ksef_status: 'accepted', ksef_number: uid('KSEF') })
    await expect(cancel(accepted)).rejects.toThrow(/jest w KSeF/)
    const queued = await invoice(companyId, { ksef_status: 'queued' })
    await expect(cancel(queued)).rejects.toThrow(/jest w KSeF/)
    // numer KSeF przyjętej faktury się nie zmienia
    await expect(db.query('update sales_invoices set ksef_number = null where id = $1', [accepted])).rejects.toThrow(
      /jest w KSeF/,
    )
  })

  it('B-03b: anulowanej faktury nie da się „odanulować” ani zmienić jej kwot', async () => {
    const { companyId } = await seedCompany(db)
    const id = await invoice(companyId)
    await cancel(id)
    await expect(
      db.query(
        "update sales_invoices set status = 'issued', net_total = 1, vat_total = 0, gross_total = 1 where id = $1",
        [id],
      ),
    ).rejects.toThrow(/nie można zmienić/)
    await expect(db.query('update sales_invoices set net_total = 1 where id = $1', [id])).rejects.toThrow(
      /nie można zmienić/,
    )
    await expect(db.query("update sales_invoices set status = 'draft' where id = $1", [id])).rejects.toThrow(
      /nie można zmienić/,
    )
  })

  it('B-03c: anulowanej faktury nie da się usunąć (zapis zostaje), także gdy była w KSeF', async () => {
    const { companyId } = await seedCompany(db)
    const id = await invoice(companyId)
    await cancel(id)
    await expect(remove(id)).rejects.toThrow(/Anulowanej faktury/)
    const inKsef = await invoice(companyId, { status: 'cancelled', ksef_status: 'error', ksef_number: uid('KSEF') })
    await expect(remove(inKsef)).rejects.toThrow(/jest w KSeF/)
    await expect(db.query('update sales_invoices set gross_total = 1 where id = $1', [inKsef])).rejects.toThrow()
  })

  it('B-03d: faktury z korektą nie da się usunąć – korekta nie traci powiązania', async () => {
    const { companyId } = await seedCompany(db)
    const orig = await invoice(companyId)
    const kor = await invoice(companyId, { kind: 'KOR', corrected_invoice_id: orig })
    await cancel(orig)
    await expect(remove(orig)).rejects.toThrow()
    // także faktura jeszcze otwarta do zmian (odrzucona w KSeF), do której jest korekta
    const rejected = await invoice(companyId, { ksef_status: 'rejected' })
    const kor2 = await invoice(companyId, {
      kind: 'KOR',
      status: 'draft',
      number: null,
      corrected_invoice_id: rejected,
    })
    await expect(remove(rejected)).rejects.toThrow(/korekta/)
    const { rows } = await db.query('select id, corrected_invoice_id from sales_invoices where id = any($1)', [
      [kor, kor2],
    ])
    expect(Object.fromEntries(rows.map(r => [r.id, r.corrected_invoice_id]))).toEqual({ [kor]: orig, [kor2]: rejected })
    // po usunięciu szkicu korekty fakturę (otwartą do zmian) można usunąć jak dotąd
    expect((await remove(kor2)).rowCount).toBe(1)
    expect((await remove(rejected)).rowCount).toBe(1)
  })

  it('bez zmian: szkic (także z numerem KSeF ze zdjęcia), anulowanie poza KSeF, status KSeF i przypomnienia', async () => {
    const { companyId } = await seedCompany(db)
    const draft = await invoice(companyId, {
      status: 'draft',
      number: null,
      ksef_status: 'accepted',
      ksef_number: uid('KSEF'),
    })
    expect((await db.query('update sales_invoices set net_total = 5 where id = $1', [draft])).rowCount).toBe(1)
    expect((await remove(draft)).rowCount).toBe(1)
    const id = await invoice(companyId)
    expect((await cancel(id)).rowCount).toBe(1)
    for (const sql of [
      "update sales_invoices set ksef_status = 'error', ksef_error = 'x' where id = $1",
      'update sales_invoices set reminders_disabled = true, share_token = null where id = $1',
    ])
      expect((await db.query(sql, [id])).rowCount).toBe(1)
    const accepted = await invoice(companyId, { ksef_status: 'processing' })
    expect(
      (
        await db.query("update sales_invoices set ksef_status = 'accepted', ksef_number = $2 where id = $1", [
          accepted,
          uid('KSEF'),
        ])
      ).rowCount,
    ).toBe(1)
    // faktura spoza MiSK: dopisanie numeru KSeF, gdy go nie było
    const photo = await invoice(companyId)
    expect(
      (
        await db.query(
          "update sales_invoices set ksef_number = $2, ksef_status = 'accepted' where id = $1 and ksef_number is null",
          [photo, uid('KSEF')],
        )
      ).rowCount,
    ).toBe(1)
  })

  it('usunięcie firmy (demo i misk_purge_company) kasuje też faktury w KSeF, anulowane i z korektą', async () => {
    const demo = uid('co')
    await db.query(
      "insert into companies (id, name, is_demo, created_at) values ($1, 'Demo', true, now() - interval '9 days')",
      [demo],
    )
    const o1 = await invoice(demo, { status: 'cancelled', ksef_status: 'accepted', ksef_number: uid('KSEF') })
    await invoice(demo, { kind: 'KOR', corrected_invoice_id: o1, ksef_status: 'accepted', ksef_number: uid('KSEF') })
    expect((await db.query('delete from companies where id = $1', [demo])).rowCount).toBe(1)

    const companyId = uid('co')
    const nip = String(Math.floor(1e9 + Math.random() * 8e9))
    await db.query(
      "insert into companies (id, name, nip, created_at) values ($1, 'Stara', $2, now() - interval '2 days')",
      [companyId, nip],
    )
    const o2 = await invoice(companyId, { status: 'cancelled', ksef_number: uid('KSEF') })
    await invoice(companyId, { kind: 'KOR', corrected_invoice_id: o2, ksef_status: 'accepted' })
    await db.query("update companies set deleted_at = now(), retain_until = now() - interval '1 day' where id = $1", [
      companyId,
    ])
    await db.query('select misk_purge_company($1, $2, $3, $4, $5)', [
      companyId,
      'sa-1',
      'Superadmin',
      nip,
      'Polecenie administratora danych z dnia 17.12.2026',
    ])
    const { rows } = await db.query('select count(*)::int as n from sales_invoices where company_id = any($1)', [
      [demo, companyId],
    ])
    expect(rows[0].n).toBe(0)
  })
})
