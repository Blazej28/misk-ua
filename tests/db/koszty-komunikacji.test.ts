import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type pg from 'pg'
import { DB_URL, pool, seedCompany } from './helpers'

// migracja 478: kto, ile i czego wysłał (raport „Koszty komunikacji”)
describe.skipIf(!DB_URL)('communication_usage', () => {
  let db: pg.Pool
  beforeAll(() => {
    db = pool(1)
  })
  afterAll(() => db?.end())

  it('przypisuje wiadomości do konta, pracownika z budowy i nieznanego numeru; nieudane się nie liczą', async () => {
    const { companyId: c } = await seedCompany(db)
    const n = String(Math.floor(Math.random() * 1e6)).padStart(6, '0')
    const [owner, worker, stranger] = [`+48601${n}`, `+48602${n}`, `+48603${n}`]
    const uid = `u-${n}`
    await db.query(`insert into users (id, email, name, phone) values ($1, $2, 'Anna', $3)`, [
      uid,
      `${uid}@example.test`,
      owner,
    ])
    const w = await db.query(
      `insert into site_workers (company_id, name, phone, active) values ($1, 'Jan', $2, true) returning id`,
      [c, worker],
    )
    const wid = `worker:${w.rows[0].id}`
    const msg = (
      phone: string,
      dir: string,
      o: { status?: string; mime?: string; media?: number; raw?: object } = {},
    ) =>
      db.query(
        `insert into whatsapp_messages (from_number, to_number, direction, status, company_id, user_phone, media_content_type, num_media, raw_payload, created_at)
         values ('a', 'b', $1, $2, $3, $4, $5, $6, $7, '2020-02-10')`,
        [dir, o.status ?? 'sent', c, phone, o.mime ?? null, o.media ?? 0, o.raw ?? null],
      )
    await msg(owner, 'incoming')
    await msg(owner, 'incoming', {
      raw: { voice: true, voice_usage: [{ model: 'google/gemini-2.5-flash', input_tokens: 100, output_tokens: 20 }] },
    })
    await msg(owner, 'outgoing')
    await msg(owner, 'outgoing', { status: 'failed' })
    await msg(owner, 'outgoing', { raw: { wa_category: 'utility' } })
    await msg(worker, 'incoming', { mime: 'image/jpeg', media: 1 })
    await msg(worker, 'incoming', { mime: 'image/jpeg', media: 1 })
    await msg(stranger, 'incoming', { mime: 'application/pdf', media: 1 })
    await db.query(
      `insert into ai_token_usage (company_id, user_id, source, model, input_tokens, output_tokens, cost_usd, created_at)
       values ($1, $2, 'photos', 'm', 10, 5, 0.001, '2020-02-10'), ($1, null, 'documents', 'm', 10, 5, null, '2020-02-10'),
              ($1, null, 'documents', 'm', 10, 5, 0.002, '2020-03-01')`,
      [c, wid],
    )
    await db.query(
      `insert into ai_assistant_usage (company_id, user_id, model, input_tokens, output_tokens, channel, cost_usd, created_at)
       values ($1, $2, 'm', 1000, 50, 'app', 0.17, '2020-02-10')`,
      [c, uid],
    )
    // Pracownik, który ma też konto z tym samym numerem: jego zdjęcia liczą się przy koncie
    const w2 = await db.query(
      `insert into site_workers (company_id, name, phone, active) values ($1, 'Anna B.', $2, true) returning id`,
      [c, owner],
    )
    await db.query(
      `insert into ai_token_usage (company_id, user_id, source, model, cost_usd, created_at)
       values ($1, $2, 'photos', 'm', 0.001, '2020-02-10')`,
      [c, `worker:${w2.rows[0].id}`],
    )
    const { rows } = await db.query(
      `select person, person_name, kind, quantity::int q, usd::float usd, tokens_in::int tin
       from communication_usage('2020-02-01', '2020-03-01') where company_id = $1 order by person nulls first, kind`,
      [c],
    )
    const tel = `tel:48603${n}`
    const line = (person: string | null, person_name: string | null, kind: string, q: number, usd = 0, tin = 0) => ({
      person,
      person_name,
      kind,
      q,
      usd,
      tin,
    })
    const key = (r: { person: string | null; kind: string }) => `${r.person}|${r.kind}`
    const byKey = (a: { person: string | null; kind: string }, b: { person: string | null; kind: string }) =>
      key(a) < key(b) ? -1 : 1
    expect(rows.sort(byKey)).toEqual(
      [
        line(null, null, 'ai:documents', 1, 0, 10),
        line(tel, null, 'wa_file', 1),
        line(uid, 'Anna', 'ai:photos', 1, 0.001),
        line(uid, 'Anna', 'ask_app', 1, 0.17),
        line(uid, 'Anna', 'wa_notice', 1),
        line(uid, 'Anna', 'wa_reply', 1),
        line(uid, 'Anna', 'wa_text', 1),
        line(uid, 'Anna', 'wa_voice', 1, 0, 100),
        line(wid, 'Jan', 'ai:photos', 1, 0.001),
        line(wid, 'Jan', 'wa_photo', 2),
      ].sort(byKey),
    )
  })

  it('zwykłe konta nie mogą jej wywołać', async () => {
    const { rows } = await db.query(
      `select has_function_privilege('authenticated', 'communication_usage(timestamptz, timestamptz)', 'execute') a,
              has_function_privilege('service_role', 'communication_usage(timestamptz, timestamptz)', 'execute') s`,
    )
    expect(rows).toEqual([{ a: false, s: true }])
  })
})
