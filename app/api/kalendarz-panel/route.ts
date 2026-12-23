import { NextRequest, NextResponse } from 'next/server'
import { jsonError, requireCompanyAccess, requireUser } from '@/lib/auth/company-access'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { safeErrorText } from '@/lib/security/safe-error'
import { addDays, cleanKey, isIsoDate, normalizeLayout, todayIn, type CalItem } from '@/lib/cal-panel/core'
import { TAX_TYPE_LABELS, type TaxType } from '@/lib/types'
import { CT } from '@/lib/cal-panel/texts'
import { deadlinesFor } from '@/lib/tax/deadlines'
import { profileOf } from '@/lib/si-msk/assistant-agenda'
import { siSectionsFor } from '@/lib/si-msk/scope'
import { createReminder } from '@/lib/si-msk/reminders'
import { cleanReminderText, localToUtc } from '@/lib/si-msk/reminders-core'
import { googleConfigured } from '@/lib/gcal/google'
import { localParts } from '@/lib/gcal/core'
import { calendarErrorText, eventsBetween, getConnection, TZ } from '@/lib/gcal/store'

export const dynamic = 'force-dynamic'
const NO_STORE = { headers: { 'Cache-Control': 'no-store' } }
const MAX_DAYS = 62

/**
 * Panel kalendarza (po prawej stronie panelu).
 * GET ?company_id&from&to – zadania w dniach: spotkania z Kalendarza Google osoby, terminy podatków (profil firmy i od księgowej),
 *   płatności (zakupy do zapłaty, terminy faktur sprzedaży – tylko gdy rola widzi faktury/zakupy), zadania i przypomnienia osoby;
 *   razem z układem panelu osoby i stanem połączenia z Google.
 * PATCH { layout } – zapis układu; { key, done } – zadanie zrobione / do zrobienia.
 * POST { company_id, text, date, time? } – nowe zadanie (przypomnienie MiSKi o tej porze, bez godziny 08:00).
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
    const { data } = await db
      .from('calendar_task_done')
      .select('key')
      .eq('user_id', userId)
      .gte('day', from)
      .lte('day', to)
      .limit(2000)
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
          .gte('due_date', from)
          .lte('due_date', to)
          .limit(200)
        if (error) throw error
        for (const t of data ?? []) {
          const key = `obl:${t.id}`
          items.push({
            key,
            date: String(t.due_date),
            title: CT.taxFromAccountant(TAX_TYPE_LABELS[t.tax_type as TaxType] ?? String(t.tax_type ?? ''), String(t.month ?? '')),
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
          .neq('review_status', 'hidden')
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
          .select('id, number, buyer_name, gross_total, paid_amount, currency, due_date, payment_status')
          .eq('company_id', companyId)
          .eq('status', 'issued')
          .gte('due_date', from)
          .lte('due_date', to)
          .limit(300)
        if (error) throw error
        for (const r of data ?? []) {
          const left = Number(r.gross_total || 0) - Number(r.paid_amount || 0)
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

  // Własne zadania i przypomnienia osoby (wszystkie firmy – są osobiste)
  tasks.push(
    safe('reminders', async () => {
      const { data, error } = await db
        .from('miska_reminders')
        .select('id, text, remind_at, link, status')
        .eq('user_id', userId)
        .neq('status', 'cancelled')
        .gte('remind_at', localToUtc(from, '00:00', TZ)!.toISOString())
        .lte('remind_at', localToUtc(to, '23:59', TZ)!.toISOString())
        .order('remind_at')
        .limit(300)
      if (error) throw error
      for (const r of data ?? []) {
        const p = localParts(new Date(r.remind_at), TZ)
        push({
          key: `rem:${r.id}`,
          date: p.date,
          time: p.time,
          title: String(r.text),
          kind: 'reminder',
          href: r.link ?? null,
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
          if (e.start?.dateTime) {
            const p = localParts(new Date(e.start.dateTime), TZ)
            date = p.date
            time = p.time
          } else if (e.start?.date) date = e.start.date
          if (!date || !isIsoDate(date)) continue
          push({
            key: `g:${e.id ?? `${date}:${time}:${e.summary ?? ''}`}`.slice(0, 200).replace(/[^\w:./|@-]/g, '_'),
            date,
            time,
            title: e.summary || '—',
            sub: e.location ?? null,
            kind: 'google',
            href: e.htmlLink ?? null,
            external: true,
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
    return NextResponse.json({ error: safeErrorText(e) }, { status: 500 })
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
  const text = cleanReminderText(body?.text)
  const date = isIsoDate(body?.date) ? (body!.date as string) : null
  const time = typeof body?.time === 'string' && /^\d{1,2}:\d{2}$/.test(body.time) ? body.time : null
  if (!text || !date) return jsonError(400, CT.addPlaceholder)
  const at = localToUtc(date, time, TZ)
  if (!at) return jsonError(400, CT.addPlaceholder)
  try {
    const db = createServiceRoleClient()
    const r = await createReminder(db, { userId: u.user.id, companyId, text, at })
    // zadanie na chwilę, która już minęła (np. dziś bez godziny po 8:00): tylko na liście, bez powiadomienia
    if (at.getTime() <= Date.now()) {
      const now = new Date().toISOString()
      await db.from('miska_reminders').update({ status: 'sent', sent_at: now, seen_at: now }).eq('id', r.id)
    }
    return NextResponse.json({ ok: true, id: r.id })
  } catch (e) {
    return NextResponse.json({ error: safeErrorText(e) }, { status: 500 })
  }
}
