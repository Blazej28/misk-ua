import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireUser } from '@/lib/auth/company-access'
import { isMissingTable } from '@/lib/db-missing'
import { PERSONAL_INTRO_NOTICE, introDue } from '@/lib/personal/notice'
import { safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'



/**
 * GET /api/konto-prywatne
 * Konto prywatne zalogowanej osoby (albo null) i czy widziała już okienko informacyjne.
 */
export async function GET() {
  const u = await requireUser()
  if (u.error) return u.error
  const supabase = createServiceRoleClient()
  const [{ data: account, error }, { data: notice }, { data: me }] = await Promise.all([
    supabase.from('personal_accounts').select('*').eq('user_id', u.user.id).maybeSingle(),
    supabase.from('user_notices').select('seen_at').eq('user_id', u.user.id).eq('notice', PERSONAL_INTRO_NOTICE).maybeSingle(),
    supabase.from('users').select('created_at, is_demo').eq('id', u.user.id).maybeSingle(),
  ])
  if (isMissingTable(error)) return NextResponse.json({ ready: false, account: null, introSeen: true })
  return NextResponse.json(
    { ready: true, account: account ?? null, introSeen: !!notice || !introDue(me), user: { name: u.user.name, email: u.user.email } },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}

/**
 * POST { action: 'create', first_name?, last_name? } – zakłada konto prywatne (jedno na osobę, powtórka nic nie psuje)
 * POST { action: 'intro_seen', choice? } – zapamiętuje, że okienko zostało pokazane
 * POST { action: 'update', first_name?, last_name?, tax_office? }
 */
export async function POST(request: NextRequest) {
  const u = await requireUser()
  if (u.error) return u.error
  const body = await request.json().catch(() => ({}))
  const supabase = createServiceRoleClient()
  const userId = u.user.id
  const clean = (v: unknown) => (typeof v === 'string' ? v.trim().slice(0, 120) || null : null)

  if (body.action === 'intro_seen') {
    const { error } = await supabase
      .from('user_notices')
      .upsert({ user_id: userId, notice: PERSONAL_INTRO_NOTICE, choice: clean(body.choice), seen_at: new Date().toISOString() }, { onConflict: 'user_id,notice' })
    if (error && !isMissingTable(error)) return NextResponse.json({ error: safeErrorText(error?.message) }, { status: 500 })
    return NextResponse.json({ ok: true })
  }

  if (body.action === 'create' || body.action === 'update') {
    const [first, ...rest] = (u.user.name || '').trim().split(/\s+/)
    const row: Record<string, unknown> = { user_id: userId, updated_at: new Date().toISOString() }
    const fn = clean(body.first_name)
    const ln = clean(body.last_name)
    if (body.action === 'create') {
      row.first_name = fn ?? (first || null)
      row.last_name = ln ?? (rest.join(' ') || null)
    } else {
      if (fn !== null) row.first_name = fn
      if (ln !== null) row.last_name = ln
      if ('tax_office' in body) row.tax_office = clean(body.tax_office)
    }
    const { data, error } = body.action === 'create'
      ? await supabase.from('personal_accounts').upsert(row, { onConflict: 'user_id', ignoreDuplicates: true }).select('*').maybeSingle()
      : await supabase.from('personal_accounts').update(row).eq('user_id', userId).select('*').maybeSingle()
    if (error) {
      return NextResponse.json(
        { error: isMissingTable(error) ? 'Konto prywatne będzie dostępne za chwilę (trwa aktualizacja bazy).' : error.message },
        { status: isMissingTable(error) ? 409 : 500 },
      )
    }
    if (body.action === 'create') {
      await supabase
        .from('user_notices')
        .upsert({ user_id: userId, notice: PERSONAL_INTRO_NOTICE, choice: 'created', seen_at: new Date().toISOString() }, { onConflict: 'user_id,notice' })
    }
    const account = data ?? (await supabase.from('personal_accounts').select('*').eq('user_id', userId).maybeSingle()).data
    return NextResponse.json({ ok: true, account })
  }

  return NextResponse.json({ error: 'Nieznana akcja' }, { status: 400 })
}
