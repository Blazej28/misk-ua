import { beforeEach, describe, expect, it, vi } from 'vitest'
import { remindNow, runSignReminders, signReminderOverview } from '@/lib/hr/contracts/sign-reminders'
import { SR } from '@/lib/hr/contracts/register-texts'
import {
  SIGN_REMINDER_EVERY_DAYS,
  dueSignatureReminder,
  manualReminderAllowed,
  nextSignReminderAt,
} from '@/lib/hr/contracts/sign'

/**
 * Przypomnienia o brakujących podpisanych umowach: wysyłanie (dzwonek + WhatsApp + historia), ponawianie co 7 dni,
 * zatrzymanie po skanie / „Nie pilnuj podpisu”, ręczne „Przypomnij teraz” i brak dubli przy dwóch cronach naraz.
 * Baza to prosta atrapa w pamięci (te same filtry, których używa kod: eq, in, or(is.null / lt), gte, update, insert).
 */

type Row = Record<string, unknown>
const { db } = vi.hoisted(() => ({ db: {} as Record<string, Record<string, unknown>[]> }))
let ids = 0

function matches(r: Row, f: (r: Row) => boolean) {
  return f(r)
}

class Query implements PromiseLike<{ data: unknown; error: null | { message: string } }> {
  private filters: ((r: Row) => boolean)[] = []
  private op: 'select' | 'update' | 'insert' = 'select'
  private patch: Row = {}
  private rows: Row[] = []
  private single = false
  private max = Infinity
  constructor(private table: string) {}
  select() {
    return this
  }
  eq(c: string, v: unknown) {
    this.filters.push(r => r[c] === v)
    return this
  }
  in(c: string, v: unknown[]) {
    this.filters.push(r => v.includes(r[c]))
    return this
  }
  gte(c: string, v: string) {
    this.filters.push(r => String(r[c]) >= v)
    return this
  }
  or(expr: string) {
    const parts = expr.split(',').map(p => {
      const [col, op, ...rest] = p.split('.')
      const val = rest.join('.')
      return (r: Row) => (op === 'is' ? r[col] == null : op === 'lt' ? r[col] != null && String(r[col]) < val : false)
    })
    this.filters.push(r => parts.some(p => p(r)))
    return this
  }
  order() {
    return this
  }
  limit(n: number) {
    this.max = n
    return this
  }
  update(p: Row) {
    this.op = 'update'
    this.patch = p
    return this
  }
  insert(rows: Row | Row[]) {
    this.op = 'insert'
    this.rows = Array.isArray(rows) ? rows : [rows]
    return this
  }
  maybeSingle() {
    this.single = true
    return this
  }
  private run() {
    const t = (db[this.table] ??= [])
    if (this.op === 'insert') {
      for (const r of this.rows) {
        // unikalny wpis automatyczny na osobę i dzień (jak indeks w migracji)
        if (
          this.table === 'hr_contract_sign_reminders' &&
          r.kind === 'auto' &&
          t.some(x => x.kind === 'auto' && x.worker_id === r.worker_id && x.sent_on === r.sent_on)
        ) {
          return {
            data: null,
            error: { message: 'duplicate key value violates unique constraint "uq_hr_sign_reminders_auto_day"' },
          }
        }
      }
      for (const r of this.rows) t.push({ id: `id${++ids}`, ...r })
      return { data: null, error: null }
    }
    const hit = t.filter(r => this.filters.every(f => matches(r, f))).slice(0, this.max)
    if (this.op === 'update') for (const r of hit) Object.assign(r, this.patch)
    return { data: this.single ? (hit[0] ?? null) : hit.map(r => ({ ...r })), error: null }
  }
  then<A, B>(
    ok?: ((v: { data: unknown; error: null | { message: string } }) => A | PromiseLike<A>) | null,
    err?: ((e: unknown) => B | PromiseLike<B>) | null,
  ) {
    return Promise.resolve(this.run()).then(ok, err)
  }
}

vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => ({ from: (t: string) => new Query(t) }) }))
vi.mock('@/lib/email/send', () => ({ emailConfigured: () => false, sendEmail: vi.fn(), textToHtml: (s: string) => s }))
const { wa } = vi.hoisted(() => ({
  wa: vi.fn(async (_o: { to: string; body: string }) => ({ ok: true as const, sid: 'x', queued: false })),
}))
vi.mock('@/lib/whatsapp/send', () => ({
  whatsappConfigured: () => true,
  sendOrQueueWhatsApp: (o: { to: string; body: string }) => wa(o),
}))

const DAY = 86_400_000
const T0 = Date.parse('2026-11-01T07:00:00Z')
const C = 'c1'

function seed() {
  for (const k of Object.keys(db)) delete db[k]
  db.companies = [{ id: C, name: 'Budex sp. z o.o.' }]
  db.company_users = [
    {
      company_id: C,
      user_id: 'u1',
      role: 'company_owner',
      permissions: null,
      users: { id: 'u1', name: 'Jan Właściciel', email: 'jan@example.com', phone: '+48500100200' },
    },
    {
      company_id: C,
      user_id: 'u2',
      role: 'invoicer',
      permissions: null,
      users: { id: 'u2', name: 'Fakturzystka', email: 'f@example.com', phone: '+48500100300' },
    },
  ]
  db.attendance_workers = [
    {
      id: 'w1',
      company_id: C,
      active: true,
      first_name: 'Anna',
      last_name: 'Nowak',
      contract_sign_status: 'to_sign',
      contract_sign_since: new Date(T0).toISOString(),
      contract_sign_reminder_sent_at: null,
    },
  ]
  db.client_notifications = []
  db.hr_contract_sign_reminders = []
  wa.mockClear()
}

describe('harmonogram 7 dni (czyste funkcje)', () => {
  it('pierwsze po 7 dniach od przygotowania, potem co 7 dni', () => {
    expect(SIGN_REMINDER_EVERY_DAYS).toBe(7)
    const w = {
      contract_sign_status: 'to_sign',
      contract_sign_since: new Date(T0).toISOString(),
      contract_sign_reminder_sent_at: null,
    }
    expect(dueSignatureReminder(w, T0 + 6 * DAY)).toBe(false)
    expect(dueSignatureReminder(w, T0 + 7 * DAY)).toBe(true)
    expect(nextSignReminderAt(w, T0)).toBe(new Date(T0 + 7 * DAY).toISOString())
    const after = { ...w, contract_sign_reminder_sent_at: new Date(T0 + 7 * DAY).toISOString() }
    expect(dueSignatureReminder(after, T0 + 10 * DAY)).toBe(false)
    expect(dueSignatureReminder(after, T0 + 14 * DAY)).toBe(true)
  })
  it('stop po skanie i po „Nie pilnuj podpisu”', () => {
    expect(
      dueSignatureReminder(
        { contract_sign_status: 'scanned', contract_sign_since: new Date(T0).toISOString() },
        T0 + 100 * DAY,
      ),
    ).toBe(false)
    expect(dueSignatureReminder({ contract_sign_status: null }, T0 + 100 * DAY)).toBe(false)
    expect(nextSignReminderAt({ contract_sign_status: null })).toBeNull()
  })
  it('ręczne ponowienie najwyżej raz na 10 minut', () => {
    const w = { contract_sign_status: 'to_sign', contract_sign_reminder_sent_at: new Date(T0).toISOString() }
    expect(manualReminderAllowed(w, T0 + 5 * 60_000)).toBe(false)
    expect(manualReminderAllowed(w, T0 + 11 * 60_000)).toBe(true)
  })
})

describe('wysyłanie, ponawianie i zatrzymywanie (cron + atrapa bazy)', () => {
  beforeEach(seed)

  it('przed 7 dniem nic nie wychodzi', async () => {
    const r = await runSignReminders(undefined, T0 + 6 * DAY)
    expect(r.sent).toBe(0)
    expect(db.client_notifications).toHaveLength(0)
    expect(wa).not.toHaveBeenCalled()
  })

  it('7. dzień: dzwonek + WhatsApp do właściciela (nie do fakturzystki) + wpis w historii', async () => {
    const r = await runSignReminders(undefined, T0 + 7 * DAY)
    expect(r.sent).toBe(1)
    expect(db.client_notifications).toHaveLength(1)
    expect(wa).toHaveBeenCalledTimes(1)
    const msg = wa.mock.calls[0][0]
    expect(msg.to).toBe('+48500100200')
    expect(msg.body).toBe(`${SR.message(['Anna Nowak'], 'Budex sp. z o.o.')} ${SR.whatsappTail(1)}`)
    expect(msg.body).toContain('Anna Nowak')
    expect(db.hr_contract_sign_reminders).toHaveLength(1)
    expect(db.hr_contract_sign_reminders[0]).toMatchObject({
      worker_id: 'w1',
      kind: 'auto',
      channels: { bell: true, whatsapp: 1 },
    })
  })

  it('bez dubli: drugi cron tego samego dnia i kilka dni później nic nie wysyła', async () => {
    await runSignReminders(undefined, T0 + 7 * DAY)
    const again = await runSignReminders(undefined, T0 + 7 * DAY + 60_000)
    const later = await runSignReminders(undefined, T0 + 10 * DAY)
    expect(again.sent + later.sent).toBe(0)
    expect(wa).toHaveBeenCalledTimes(1)
    expect(db.hr_contract_sign_reminders).toHaveLength(1)
  })

  it('ponawianie co 7 dni, dopóki nie ma skanu', async () => {
    await runSignReminders(undefined, T0 + 7 * DAY)
    await runSignReminders(undefined, T0 + 14 * DAY)
    await runSignReminders(undefined, T0 + 21 * DAY)
    expect(wa).toHaveBeenCalledTimes(3)
    expect(db.hr_contract_sign_reminders.filter(h => h.kind === 'auto')).toHaveLength(3)
  })

  it('zatrzymanie: skan (scanned) i „Nie pilnuj podpisu” (null) kończą przypomnienia', async () => {
    await runSignReminders(undefined, T0 + 7 * DAY)
    db.attendance_workers[0].contract_sign_status = 'scanned'
    expect((await runSignReminders(undefined, T0 + 14 * DAY)).sent).toBe(0)
    db.attendance_workers[0].contract_sign_status = null
    expect((await runSignReminders(undefined, T0 + 28 * DAY)).sent).toBe(0)
    expect(wa).toHaveBeenCalledTimes(1)
  })

  it('wyłączony moduł Kadry w firmie: brak przypomnień', async () => {
    const r = await runSignReminders(undefined, T0 + 7 * DAY, new Set([C]))
    expect(r.sent).toBe(0)
  })

  it('„Przypomnij teraz”: wysyła od razu, blokuje dubel przez 10 minut, następne automatyczne 7 dni później', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(T0 + 3 * DAY)
    const first = await remindNow(C, ['w1'], 'u1', T0 + 3 * DAY)
    expect(first.workers).toBe(1)
    const dub = await remindNow(C, ['w1'], 'u1', T0 + 3 * DAY + 60_000)
    expect(dub).toMatchObject({ workers: 0, tooSoon: true })
    expect(db.hr_contract_sign_reminders).toHaveLength(1)
    expect(db.hr_contract_sign_reminders[0]).toMatchObject({ kind: 'manual', sent_by: 'u1' })
    // cron w 7. dniu od przygotowania: od ręcznego minęło 4 dni – jeszcze nie
    expect((await runSignReminders(undefined, T0 + 7 * DAY)).sent).toBe(0)
    expect((await runSignReminders(undefined, T0 + 10 * DAY)).sent).toBe(1)
    const ov = await signReminderOverview(C, T0 + 10 * DAY)
    expect(ov).toMatchObject({
      count: 1,
      last: new Date(T0 + 10 * DAY).toISOString(),
      next: new Date(T0 + 17 * DAY).toISOString(),
    })
    expect(ov.workers[0]).toMatchObject({ count: 2, canRemind: false })
    vi.useRealTimers()
  })

  it('izolacja firm: ręczne przypomnienie nie rusza osoby z innej firmy', async () => {
    db.attendance_workers.push({
      id: 'w9',
      company_id: 'c2',
      active: true,
      first_name: 'Obcy',
      last_name: 'Pracownik',
      contract_sign_status: 'to_sign',
      contract_sign_since: new Date(T0).toISOString(),
      contract_sign_reminder_sent_at: null,
    })
    const r = await remindNow(C, ['w9'], 'u1', T0 + DAY)
    expect(r.workers).toBe(0)
    expect(db.attendance_workers.find(w => w.id === 'w9')!.contract_sign_reminder_sent_at).toBeNull()
  })
})
