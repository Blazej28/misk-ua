import { TAX_TYPE_LABELS, type TaxType } from '@/lib/types'
import { leftToPay } from '@/lib/invoicing/due'
import { NextRequest, NextResponse } from 'next/server'
import { jsonError, requireCompanyAccess, requireUser } from '@/lib/auth/company-access'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'
import {
  addDays,
  cleanKey,
  isIsoDate,
  normalizeLayout,
  spanDates,
  spanLength,
  todayIn,
  type CalItem,
} from '@/lib/cal-panel/core'
import { CT } from '@/lib/cal-panel/texts'
import { deadlinesFor } from '@/lib/tax/deadlines'
import { profileOf } from '@/lib/si-msk/assistant-agenda'
import { siSectionsFor } from '@/lib/si-msk/scope'
import { createReminder } from '@/lib/si-msk/reminders'
import { cleanReminderText, localToUtc } from '@/lib/si-msk/reminders-core'
import { googleConfigured } from '@/lib/gcal/google'
import { localParts } from '@/lib/gcal/core'
import { calendarErrorText, eventsBetween, getConnection, TZ } from '@/lib/gcal/store'
import { withEffectiveDue } from '@/lib/tax/due-dates'
import { allRows } from '@/lib/supabase/fetch-all'

export const dynamic = 'force-dynamic'
const NO_STORE = { headers: { 'Cache-Control': 'no-store' } }
const MAX_DAYS = 62
/** Najdłuższe własne wydarzenie (dni). */
const MAX_SPAN = 366
const dm = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}`
const UUID = /^[0-9a-f-]{36}$/i

/**
 * Panel kalendarza (po prawej stronie panelu).
 * GET ?company_id&from&to – zadania w dniach: spotkania z Kalendarza Google osoby, terminy podatków (profil firmy i od księgowej),
 *   płatności (zakupy do zapłaty, terminy faktur sprzedaży – tylko gdy rola widzi faktury/zakupy), zadania i przypomnienia osoby;
 *   razem z układem panelu osoby i stanem połączenia z Google.
 * PATCH { layout } – zapis układu; { key, done } – zadanie zrobione / do zrobienia;
 *   { id, text, date, time?, end_date? } – zmiana własnego zadania/wydarzenia.
 * POST { company_id, text, date, time?, end_date? } – nowe zadanie (przypomnienie MiSKi o tej porze, bez godziny 08:00);
 *   z end_date – wydarzenie na kilka dni (w każdym dniu w kalendarzu, przypomnienie raz, pierwszego dnia).
 * DELETE ?id – usunięcie własnego zadania/wydarzenia.
 */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('company_id')
  const u = await requireUser()
  if (u.error) return u.error
  const userId = u.user.id
  const db = createServiceRoleClient()

  const prefs = await db.from('miska_user_prefs').select('calendar_layout').eq('user_id', userId).maybeSingle()
  const layout = prefs.error || !prefs.data?.calendar_layout ? null : normalizeLayout(prefs.data.calendar_layout)
  if (sp.get('layout_only') === '1') return NextResponse.json({ layout }, NO_STORE)

  const today = todayIn(TZ)
  const from = isIsoDate(sp.get('from')) ? sp.get('from')! : today
  let to = isIsoDate(sp.get('to')) ? sp.get('to')! : addDays(from, 41)
  if (to < from || to > addDays(from, MAX_DAYS)) to = addDays(from, 41)

  const items: CalItem[] = []
  const errors: string[] = []
  const safe = async (name: string, fn: () => Promise<void>) => {
    try {
      await fn()
    } catch (e) {
      errors.push(`${name}: ${safeErrorText(e).slice(0, 120)}`)
    }
  }

  let sections: string[] = []
  if (companyId) {
    const a = await requireCompanyAccess(companyId, { write: false })
    if (a.error) return a.error
    sections = siSectionsFor(a.access.role, a.access.permissions, a.access.isSuperAdmin)
  }

  const done = new Set<string>()
  {
    const { data } = await allRows(
      db.from('calendar_task_done').select('key').eq('user_id', userId).gte('day', from).lte('day', to),
      { key: ['user_id', 'key'] },
    )
    for (const r of data ?? []) done.add(String(r.key))
  }
  const push = (i: Omit<CalItem, 'done'>) => items.push({ ...i, done: done.has(i.key) })

  const tasks: Promise<void>[] = []

  // Terminy podatkowe z profilu firmy + podatki wysłane przez księgową
  if (companyId && sections.includes('taxes'))
    tasks.push(
      safe('taxes', async () => {
        const p = await profileOf(db, companyId, Number(from.slice(0, 4)))
        if (p)
          for (const d of deadlinesFor(p, from, to))
            push({
              key: `tax:${d.code}:${d.period}:${d.date}`,
              date: d.date,
              title: d.label,
              sub: d.period || null,
              kind: 'tax',
              href: '/tax-obligations',
            })
        const { data, error } = await db
          .from('tax_obligations')
          .select('id, tax_type, month, due_date, status')
          .eq('company_id', companyId)
          .not('sent_at', 'is', null)
          // Termin z dnia wolnego przechodzi na dzień roboczy, więc pobieramy też kilka dni wcześniej
          .gte('due_date', addDays(from, -7))
          .lte('due_date', to)
          .limit(200)
        if (error) throw error
        for (const t of withEffectiveDue(data)) {
          if (!t.due_date || t.due_date < from || t.due_date > to) continue
          const key = `obl:${t.id}`
          items.push({
            key,
            date: String(t.due_date),
            title: CT.taxFromAccountant(
              TAX_TYPE_LABELS[t.tax_type as TaxType] ?? String(t.tax_type ?? ''),
              String(t.month ?? ''),
            ),
            kind: 'tax',
            href: '/tax-obligations',
            done: done.has(key) || t.status === 'paid',
          })
        }
      }),
    )

  // Płatności: zakupy do zapłaty i terminy faktur sprzedaży
  if (companyId && sections.includes('costs'))
    tasks.push(
      safe('pay_out', async () => {
        const { data, error } = await db
          .from('ksef_imported_invoices')
          .select('id, invoice_number, seller_name, gross_amount, paid_amount, currency, due_date, payment_status')
          .eq('company_id', companyId)
          .eq('subject_type', 'Subject2')
          .not('review_status', 'in', '(hidden,rejected)')
          .gte('due_date', from)
          .lte('due_date', to)
          .limit(300)
        if (error) throw error
        for (const r of data ?? []) {
          const left = Number(r.gross_amount || 0) - Number(r.paid_amount || 0)
          const key = `out:${r.id}`
          items.push({
            key,
            date: String(r.due_date),
            title: CT.payOutTitle(String(r.seller_name ?? '?')),
            sub: `${r.invoice_number ?? ''} · ${Math.max(left, 0).toFixed(2)} ${r.currency ?? ''}`.trim(),
            kind: 'pay_out',
            href: '/invoices?tab=purchases',
            done: done.has(key) || r.payment_status === 'paid' || left <= 0.009,
          })
        }
      }),
    )
  if (companyId && sections.includes('sales'))
    tasks.push(
      safe('pay_in', async () => {
        const { data, error } = await db
          .from('sales_invoices')
          .select(
            'id, number, buyer_name, gross_total, corrections_total, paid_amount, currency, due_date, payment_status',
          )
          .eq('company_id', companyId)
          .eq('status', 'issued')
          .gte('due_date', from)
          .lte('due_date', to)
          .limit(300)
        if (error) throw error
        for (const r of data ?? []) {
          const left = leftToPay(r)
          const key = `in:${r.id}`
          items.push({
            key,
            date: String(r.due_date),
            title: CT.payInTitle(String(r.number ?? ''), String(r.buyer_name ?? '?')),
            sub: `${Math.max(left, 0).toFixed(2)} ${r.currency ?? ''}`,
            kind: 'pay_in',
            href: `/invoices/sales/${r.id}`,
            done: done.has(key) || r.payment_status === 'paid' || left <= 0.009,
          })
        }
      }),
    )

  // Własne zadania i przypomnienia osoby (wszystkie firmy – są osobiste); wydarzenie na kilka dni pokazuje się w każdym dniu
  tasks.push(
    safe('reminders', async () => {
      const fromAt = localToUtc(from, '00:00', TZ)!.toISOString()
      const toAt = localToUtc(to, '23:59', TZ)!.toISOString()
      let res = await db
        .from('miska_reminders')
        .select('id, text, remind_at, link, status, end_date, all_day')
        .eq('user_id', userId)
        .neq('status', 'cancelled')
        .lte('remind_at', toAt)
        .or(`remind_at.gte."${fromAt}",end_date.gte.${from}`)
        .order('remind_at')
        .limit(300)
      // baza bez migracji 338 (chwila po wdrożeniu) – jak dawniej, jeden dzień
      if (res.error && /end_date|all_day/.test(res.error.message))
        res = (await db
          .from('miska_reminders')
          .select('id, text, remind_at, link, status')
          .eq('user_id', userId)
          .neq('status', 'cancelled')
          .gte('remind_at', fromAt)
          .lte('remind_at', toAt)
          .order('remind_at')
          .limit(300)) as typeof res
      if (res.error) throw res.error
      for (const r of res.data ?? []) {
        const p = localParts(new Date(r.remind_at), TZ)
        const end = isIsoDate(r.end_date) && r.end_date > p.date ? r.end_date : null
        const allDay = r.all_day === true
        const days = spanDates(p.date, end, from, to)
        const key = `rem:${r.id}`
        for (const d of days)
          items.push({
            key,
            date: d,
            time: allDay || d !== p.date ? null : p.time,
            title: String(r.text),
            sub: end ? CT.spanSub(dm(p.date), dm(end)) : null,
            kind: 'reminder',
            href: r.link ?? null,
            done: done.has(key),
            id: String(r.id),
            start: p.date,
            end,
            allDay,
          })
      }
    }),
  )

  // Kalendarz Google osoby
  let google: { configured: boolean; connected: boolean; error: string | null } = {
    configured: googleConfigured(),
    connected: false,
    error: null,
  }
  tasks.push(
    safe('google', async () => {
      if (u.user.previewBy) return
      const c = await getConnection(userId).catch(() => null)
      if (!c) return
      google = { ...google, connected: true }
      try {
        const list = await eventsBetween(c, from, to)
        for (const e of list.slice(0, 400)) {
          let date: string | null = null
          let time: string | null = null
          let end: string | null = null
          if (e.start?.dateTime) {
            const p = localParts(new Date(e.start.dateTime), TZ)
            date = p.date
            time = p.time
            if (e.end?.dateTime) {
              // koniec o północy = poprzedni dzień
              const q = localParts(new Date(new Date(e.end.dateTime).getTime() - 60000), TZ)
              if (q.date > date) end = q.date
            }
          } else if (e.start?.date) {
            date = e.start.date
            // w Google koniec wydarzenia całodniowego to dzień PO ostatnim
            if (isIsoDate(e.end?.date)) {
              const last = addDays(e.end!.date!, -1)
              if (last > date) end = last
            }
          }
          if (!date || !isIsoDate(date)) continue
          const key = `g:${e.id ?? `${date}:${time}:${e.summary ?? ''}`}`.slice(0, 200).replace(/[^\w:./|@-]/g, '_')
          for (const d of spanDates(date, end, from, to))
            push({
              key,
              date: d,
              time: d === date ? time : null,
              title: e.summary || '—',
              sub: end ? CT.spanSub(dm(date), dm(end)) : (e.location ?? null),
              kind: 'google',
              href: e.htmlLink ?? null,
              external: true,
              start: date,
              end,
              allDay: !time,
            })
        }
      } catch (e) {
        google = { ...google, error: calendarErrorText(e).error }
      }
    }),
  )

  await Promise.all(tasks)
  return NextResponse.json({ from, to, today, items, layout, google, errors }, NO_STORE)
}

export async function PATCH(request: NextRequest) {
  const u = await requireUser()
  if (u.error) return u.error
  if (u.user.previewBy) return jsonError(403, 'Podgląd – bez zmian')
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
  if (!body) return jsonError(400, 'Brak danych')
  const db = createServiceRoleClient()
  try {
    if ('layout' in body) {
      const layout = normalizeLayout(body.layout)
      const { error } = await db
        .from('miska_user_prefs')
        .upsert(
          { user_id: u.user.id, calendar_layout: layout, updated_at: new Date().toISOString() },
          { onConflict: 'user_id' },
        )
      if (error) throw error
      return NextResponse.json({ ok: true, layout })
    }
    if (typeof body.id === 'string') {
      if (!UUID.test(body.id)) return jsonError(400, 'Zły identyfikator')
      const f = eventFields(body)
      if ('error' in f) return jsonError(400, f.error)
      const now = new Date()
      const future = f.at.getTime() > now.getTime()
      const { data, error } = await db
        .from('miska_reminders')
        .update({
          text: f.text,
          remind_at: f.at.toISOString(),
          end_date: f.end,
          all_day: f.allDay,
          // nowy termin w przyszłości = MiSKa przypomni jeszcze raz
          status: future ? 'pending' : 'sent',
          sent_at: future ? null : now.toISOString(),
          seen_at: future ? null : now.toISOString(),
        })
        .eq('id', body.id)
        .eq('user_id', u.user.id)
        .neq('status', 'cancelled')
        .select('id')
      if (error) throw error
      if (!data?.length) return jsonError(404, CT.notFound)
      return NextResponse.json({ ok: true })
    }
    const key = cleanKey(body.key)
    const day = isIsoDate(body.date) ? body.date : null
    if (!key || !day) return jsonError(400, 'Zły klucz zadania')
    if (body.done === true) {
      const { error } = await db
        .from('calendar_task_done')
        .upsert({ user_id: u.user.id, key, day, done_at: new Date().toISOString() }, { onConflict: 'user_id,key' })
      if (error) throw error
    } else {
      const { error } = await db.from('calendar_task_done').delete().eq('user_id', u.user.id).eq('key', key)
      if (error) throw error
    }
    return NextResponse.json({ ok: true })
  } catch (e) {
    return NextResponse.json({ error: safeErrorText(e) }, { status: safeErrorStatus(e) })
  }
}

export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
  const companyId = typeof body?.company_id === 'string' ? body.company_id : null
  const u = await requireUser()
  if (u.error) return u.error
  if (u.user.previewBy) return jsonError(403, 'Podgląd – bez zmian')
  if (companyId) {
    const a = await requireCompanyAccess(companyId, { write: false })
    if (a.error) return a.error
  }
  const f = eventFields(body)
  if ('error' in f) return jsonError(400, f.error)
  try {
    const db = createServiceRoleClient()
    const r = await createReminder(db, { userId: u.user.id, companyId, text: f.text, at: f.at })
    const now = new Date().toISOString()
    const patch: Record<string, unknown> = {}
    if (f.end) patch.end_date = f.end
    if (f.allDay) patch.all_day = true
    // zadanie na chwilę, która już minęła (np. dziś bez godziny po 8:00): tylko na liście, bez powiadomienia
    if (f.at.getTime() <= Date.now()) Object.assign(patch, { status: 'sent', sent_at: now, seen_at: now })
    if (Object.keys(patch).length) {
      const { error } = await db.from('miska_reminders').update(patch).eq('id', r.id)
      if (error) throw error
    }
    return NextResponse.json({ ok: true, id: r.id })
  } catch (e) {
    return NextResponse.json({ error: safeErrorText(e) }, { status: safeErrorStatus(e) })
  }
}

export async function DELETE(request: NextRequest) {
  const u = await requireUser()
  if (u.error) return u.error
  if (u.user.previewBy) return jsonError(403, 'Podgląd – bez zmian')
  const id = request.nextUrl.searchParams.get('id') ?? ''
  if (!UUID.test(id)) return jsonError(400, 'Zły identyfikator')
  try {
    const db = createServiceRoleClient()
    const { data, error } = await db
      .from('miska_reminders')
      .update({ status: 'cancelled', cancelled_at: new Date().toISOString() })
      .eq('id', id)
      .eq('user_id', u.user.id)
      .neq('status', 'cancelled')
      .select('id')
    if (error) throw error
    if (!data?.length) return jsonError(404, CT.notFound)
    return NextResponse.json({ ok: true })
  } catch (e) {
    return NextResponse.json({ error: safeErrorText(e) }, { status: safeErrorStatus(e) })
  }
}

/** Pola zadania/wydarzenia z formularza: tekst, pierwszy dzień (+ godzina), ostatni dzień. */
function eventFields(
  body: Record<string, unknown> | null,
): { text: string; at: Date; end: string | null; allDay: boolean } | { error: string } {
  const text = cleanReminderText(body?.text)
  const date = isIsoDate(body?.date) ? (body!.date as string) : null
  const time = typeof body?.time === 'string' && /^\d{1,2}:\d{2}$/.test(body.time) ? body.time : null
  if (!text || !date) return { error: CT.addPlaceholder }
  const at = localToUtc(date, time, TZ)
  if (!at) return { error: CT.addPlaceholder }
  const endRaw = isIsoDate(body?.end_date) ? (body!.end_date as string) : null
  if (endRaw && endRaw < date) return { error: CT.endBeforeStart }
  const end = endRaw && endRaw > date ? endRaw : null
  if (end && spanLength(date, end) > MAX_SPAN) return { error: CT.tooLong }
  return { text, at, end, allDay: !time }
}
