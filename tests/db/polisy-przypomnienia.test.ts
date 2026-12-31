import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type pg from 'pg'
import { DB_URL, pool, seedCompany } from './helpers'

// Audyt 360 z 22.12.2026, I04 (migracja 483): przypomnienia o polisach nie giną przy dużej liczbie polis
// i nie powtarzają się przy dwóch cronach naraz ani po awarii. Prawdziwy runner na prawdziwej bazie, bez wysyłki e-maili.

const h = vi.hoisted(() => ({
  db: null as unknown as import('pg').Pool,
  moduleOff: new Set<string>(),
  mails: [] as { subject: string; idempotencyKey?: string }[],
  mailError: null as string | null,
}))

/** Minimum PostgREST używane przez runner, na połączeniu pg. */
vi.mock('@/lib/supabase/server', () => ({
  createServiceRoleClient: () => ({
    async rpc(fn: string, args: Record<string, unknown>) {
      const keys = Object.keys(args)
      try {
        const { rows } = await h.db.query(
          `select * from public.${fn}(${keys.map((k, i) => `${k} => $${i + 1}`).join(', ')})`,
          keys.map(k => args[k]),
        )
        return { data: fn === 'policy_reminders_claim' ? rows : Object.values(rows[0])[0], error: null }
      } catch (e) {
        return { data: null, error: { message: (e as Error).message } }
      }
    },
    from(table: string) {
      const where: string[] = []
      const vals: unknown[] = []
      const p = (v: unknown) => `$${vals.push(v)}`
      let head = 'select *'
      let set = ''
      const q: Record<string, unknown> = {
        select: () => q,
        update: (v: Record<string, unknown>) => {
          head = 'update'
          set = Object.entries(v)
            .map(([k, x]) => `${k} = ${p(x)}`)
            .join(', ')
          return q
        },
        delete: () => ((head = 'delete'), q),
        eq: (k: string, v: unknown) => (where.push(`${k} = ${p(v)}`), q),
        in: (k: string, v: unknown[]) => (where.push(`${k}::text = any(${p(v)})`), q),
        is: (k: string) => (where.push(`${k} is null`), q),
        then: (ok: (v: unknown) => unknown, bad?: (e: unknown) => unknown) => {
          const w = ` where ${where.join(' and ')}`
          const sql = head === 'update' ? `update ${table} set ${set}${w}` : `${head} from ${table}${w}`
          return h.db
            .query(sql, vals)
            .then(r => ({
              // fleetEmails czyta relację users (email)
              data:
                table === 'company_users' ? r.rows.map(x => ({ ...x, users: { email: 'a@example.test' } })) : r.rows,
              count: r.rowCount,
              error: null,
            }))
            .then(ok, bad)
        },
      }
      return q
    },
  }),
}))
vi.mock('@/lib/modules/server', () => ({ companiesWithModuleDisabled: async () => h.moduleOff }))
vi.mock('@/lib/demo/guard', () => ({ DEMO_BLOCKED_MESSAGE: 'demo' }))
vi.mock('@/lib/email/send', () => ({
  emailConfigured: () => true,
  textToHtml: (s: string) => s,
  sendEmail: async (m: { subject: string }) => {
    if (h.mailError) return { error: h.mailError }
    h.mails.push(m)
    return { id: 'x' }
  },
}))

import { runPolicyReminders } from '@/lib/insurance/reminders'

const TODAY = '2030-03-01'
const run = () => runPolicyReminders(Date.now() + 25_000, TODAY)

describe.skipIf(!DB_URL)('kolejka przypomnień o polisach', () => {
  let db: pg.Pool
  let co: string
  beforeAll(async () => {
    db = h.db = pool(20)
    // Kolumny date jako tekst, tak jak oddaje je PostgREST
    const pgLib = (await import('pg')).default
    pgLib.types.setTypeParser(1082, v => v)
    co = (await seedCompany(db)).companyId
  })
  beforeEach(async () => {
    h.moduleOff = new Set()
    h.mails = []
    h.mailError = null
    await db.query('delete from insurance_policies')
    await db.query('delete from client_notifications where company_id = $1', [co])
  })
  afterAll(async () => {
    if (!db) return
    await db.query('delete from insurance_policies')
    await db.end()
  })

  const add = (n: number, end: string, extra: Record<string, unknown> = {}) => {
    const keys = Object.keys(extra)
    return db.query(
      `insert into insurance_policies (company_id, policy_number, policy_type, insurer_name, start_date, end_date${keys.map(k => `, ${k}`).join('')})
       select $1, 'P/' || i, 'oc_auto', 'PZU', '2029-04-01', $2${keys.map((_, i) => `, $${i + 4}`).join('')} from generate_series(1, $3::int) i`,
      [co, end, n, ...keys.map(k => extra[k])],
    )
  }
  const bells = async () =>
    (
      await db.query<{ policy: string; kind: string }>(
        `select metadata->>'policy_id' as policy, metadata->>'kind' as kind from client_notifications where company_id = $1`,
        [co],
      )
    ).rows
  const expireLeases = () => db.query("update policy_reminder_outbox set lease_until = now() - interval '1 second'")

  it('1001 polis i trzech wykonawców naraz: każda dostaje dokładnie jedno powiadomienie', async () => {
    await add(1001, '2030-03-20')
    const results = await Promise.all([run(), run(), run()])
    const got = await bells()
    expect(got).toHaveLength(1001)
    expect(new Set(got.map(b => b.policy)).size).toBe(1001)
    expect(results.reduce((s, r) => s + r.sent, 0)).toBe(1001)
    await expireLeases()
    expect(await run()).toMatchObject({ queued: 0, sent: 0 })
    expect(await bells()).toHaveLength(1001)
  })

  it('najbliższy koniec polisy idzie pierwszy', async () => {
    await add(1, '2030-03-30')
    await add(1, '2030-03-02')
    await db.query('select policy_reminders_enqueue($1)', [TODAY])
    const { rows } = await db.query(`select period from policy_reminders_claim('bell', 1)`)
    expect(rows).toEqual([{ period: '2030-03-02' }])
  })

  it('przerwany przebieg: paczka wraca po dzierżawie, a stary wykonawca już nic nie wyśle', async () => {
    await add(1, '2030-03-05')
    await db.query('select policy_reminders_enqueue($1)', [TODAY])
    const { rows } = await db.query(`select id, lease_token from policy_reminders_claim('bell', 10)`)
    expect(await run()).toMatchObject({ sent: 0, error: expect.stringContaining('niewysłane powiadomienia: 1') })
    await expireLeases()
    expect(await run()).toMatchObject({ sent: 1 })
    const late = await db.query(`select policy_reminder_deliver($1, $2, 't', 'b', '{}') as ok`, [
      rows[0].id,
      rows[0].lease_token,
    ])
    expect(late.rows[0].ok).toBe(false)
    expect(await bells()).toHaveLength(1)
  })

  it('dzwonek i data wysłania w jednej transakcji: błąd zapisu nie zostawia połowy', async () => {
    await add(1, '2030-03-05')
    await db.query('select policy_reminders_enqueue($1)', [TODAY])
    const { rows } = await db.query(`select id, lease_token from policy_reminders_claim('bell', 10)`)
    await expect(
      db.query(`select policy_reminder_deliver($1, $2, null, 'b', '{}')`, [rows[0].id, rows[0].lease_token]),
    ).rejects.toThrow()
    const st = await db.query(
      `select o.notified_at, p.reminder_week_sent_at from policy_reminder_outbox o join insurance_policies p on p.id = o.policy_id`,
    )
    expect(st.rows).toEqual([{ notified_at: null, reminder_week_sent_at: null }])
  })

  it('stara data wysłania z poprzedniego okresu nie blokuje, z bieżącego blokuje', async () => {
    await add(1, '2030-03-20', { reminder_month_sent_at: '2029-03-01T08:00:00Z' })
    await add(1, '2030-03-20', { reminder_month_sent_at: '2030-02-20T08:00:00Z' })
    expect(await run()).toMatchObject({ queued: 1, sent: 1 })
  })

  it('potwierdzenie płatności: raz dziennie, nie w dniu dodania polisy', async () => {
    await add(1, '2031-01-01', { payment_due_date: '2030-03-08' })
    expect(await run()).toMatchObject({ queued: 0 })
    await add(1, '2031-01-01', { payment_due_date: '2030-03-04' })
    expect(await run()).toMatchObject({ queued: 1, sent: 1 })
    expect(await run()).toMatchObject({ queued: 0, sent: 0 })
    expect((await bells()).map(b => b.kind)).toEqual(['payment_confirmation'])
  })

  it('wyłączony moduł: bez powiadomień; po włączeniu przypomnienie przychodzi', async () => {
    await add(1, '2030-03-05')
    h.moduleOff = new Set([co])
    expect(await run()).toMatchObject({ sent: 0, skipped: 1 })
    h.moduleOff = new Set()
    expect(await run()).toMatchObject({ sent: 1 })
  })

  it('nieudany e-mail ponawia się bez drugiego dzwonka, a po 6 próbach jest porzucony', async () => {
    await add(1, '2030-03-05')
    h.mailError = 'timeout'
    expect(await run()).toMatchObject({ sent: 1, emailed: 0, error: expect.stringContaining('nieudane e-maile: 1') })
    h.mailError = null
    await expireLeases()
    expect(await run()).toMatchObject({ sent: 0, emailed: 1 })
    expect(h.mails).toHaveLength(1)
    expect(h.mails[0].idempotencyKey).toMatch(/^polisa-.+-2030-03-01$/)
    expect(await bells()).toHaveLength(1)

    await add(1, '2030-03-06')
    h.mailError = 'timeout'
    for (let i = 0; i < 7; i++) {
      await run()
      await expireLeases()
    }
    const st = await db.query(
      `select email_status, email_attempts from policy_reminder_outbox where period = '2030-03-06'`,
    )
    expect(st.rows).toEqual([{ email_status: 'failed', email_attempts: 6 }])
  })

  it('kolejka i funkcje niedostępne dla anon i authenticated', async () => {
    const { rows } = await db.query(
      `select r, has_table_privilege(r, 'public.policy_reminder_outbox', 'select') as t,
              has_function_privilege(r, 'public.policy_reminders_enqueue(date)', 'execute') as e,
              has_function_privilege(r, 'public.policy_reminders_claim(text, integer, integer)', 'execute') as c,
              has_function_privilege(r, 'public.policy_reminder_deliver(uuid, uuid, text, text, jsonb)', 'execute') as d
         from unnest(array['anon', 'authenticated']) r`,
    )
    for (const r of rows) expect(r).toMatchObject({ t: false, e: false, c: false, d: false })
  })
})
