import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireSuperAdmin } from '@/lib/company-lifecycle'
import { sendPushToUser } from '@/lib/push/send'
import { AT } from '@/lib/si-msk/assistant-actions-texts'
import { SUGGESTION_STATUSES, type SuggestionStatus } from '@/lib/si-msk/suggestions'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

/** GET → sugestie użytkowników zebrane przez MiSKę (najnowsze najpierw) z osobą, firmą, formą prawną i PKD firmy. */
export async function GET() {
  const guard = await requireSuperAdmin()
  if (guard.error) return guard.error
  const db = createServiceRoleClient()
  const { data, error } = await db
    .from('miska_suggestions')
    .select(
      'id, created_at, updated_at, user_id, company_id, text, quote, kind, source, status, solution, admin_note, notified_at',
    )
    .order('created_at', { ascending: false })
    .limit(1000)
  if (error) {
    const missing = /miska_suggestions/.test(error.message)
    return NextResponse.json(
      {
        success: false,
        error: missing
          ? 'Brak tabeli sugestii – migracja MiSKa etap 5 jeszcze nie weszła'
          : safeErrorText(error.message),
      },
      { status: missing ? 503 : 500 },
    )
  }
  const uids = [...new Set((data ?? []).map(r => r.user_id).filter(Boolean))] as string[]
  const cids = [...new Set((data ?? []).map(r => r.company_id).filter(Boolean))] as string[]
  const [us, cs] = await Promise.all([
    uids.length ? db.from('users').select('id, name, email').in('id', uids) : Promise.resolve({ data: [] }),
    cids.length
      ? db.from('companies').select('id, name, legal_form, pkd_main').in('id', cids)
      : Promise.resolve({ data: [] }),
  ])
  const u = new Map(
    ((us.data ?? []) as { id: string; name: string | null; email: string | null }[]).map(x => [x.id, x]),
  )
  const c = new Map(
    ((cs.data ?? []) as { id: string; name: string | null; legal_form: string | null; pkd_main: string | null }[]).map(
      x => [x.id, x],
    ),
  )
  return NextResponse.json({
    success: true,
    suggestions: (data ?? []).map(r => ({
      ...r,
      user_name: r.user_id ? u.get(r.user_id)?.name || u.get(r.user_id)?.email || '—' : '—',
      company_name: r.company_id ? c.get(r.company_id)?.name || 'firma usunięta' : '—',
      legal_form: r.company_id ? (c.get(r.company_id)?.legal_form ?? null) : null,
      pkd_main: r.company_id ? (c.get(r.company_id)?.pkd_main ?? null) : null,
    })),
  })
}

/**
 * PATCH {id, status?, solution?, admin_note?} – status i rozwiązanie. Gdy status = „done” i jest rozwiązanie,
 * osoba dostaje raz wiadomość w okienku MiSKi (i push): co zrobiliśmy z jej sugestią.
 */
export async function PATCH(request: NextRequest) {
  const guard = await requireSuperAdmin()
  if (guard.error) return guard.error
  const b = (await request.json().catch(() => ({}))) as {
    id?: string
    status?: string
    solution?: string | null
    admin_note?: string | null
  }
  if (!b.id || !/^[0-9a-f-]{36}$/i.test(b.id)) return apiError(400, 'missing_id')
  const patch: Record<string, unknown> = { updated_at: new Date().toISOString() }
  if (b.status !== undefined) {
    if (!SUGGESTION_STATUSES.includes(b.status as SuggestionStatus))
      return NextResponse.json({ success: false, error: 'Zły status' }, { status: 400 })
    patch.status = b.status
  }
  if (b.solution !== undefined) patch.solution = (b.solution ?? '').trim().slice(0, 2000) || null
  if (b.admin_note !== undefined) patch.admin_note = (b.admin_note ?? '').trim().slice(0, 2000) || null
  const db = createServiceRoleClient()
  const { data, error } = await db
    .from('miska_suggestions')
    .update(patch)
    .eq('id', b.id)
    .select('id, user_id, company_id, text, status, solution, notified_at')
    .single()
  if (error)
    return NextResponse.json(
      { success: false, error: safeErrorText(error?.message) },
      { status: safeErrorStatus(error?.message) },
    )
  let notified = false
  if (data.status === 'done' && data.solution && !data.notified_at && data.user_id) {
    const text = AT.suggestionDone(String(data.text), String(data.solution))
    const now = new Date().toISOString()
    const ins = await db.from('miska_reminders').insert({
      user_id: data.user_id,
      company_id: data.company_id,
      kind: 'info',
      text,
      remind_at: now,
      status: 'sent',
      sent_at: now,
    })
    if (!ins.error) {
      await db.from('miska_suggestions').update({ notified_at: now }).eq('id', data.id)
      await sendPushToUser(String(data.user_id), {
        title: AT.suggestionPushTitle,
        body: text.slice(0, 220),
        url: '/',
        companyId: (data.company_id as string | null) ?? null,
        tag: `miska-suggestion-${data.id}`,
      }).catch(() => 0)
      notified = true
    }
  }
  return NextResponse.json({ success: true, notified })
}
