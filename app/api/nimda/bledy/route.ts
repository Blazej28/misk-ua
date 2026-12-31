import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireSuperAdmin } from '@/lib/company-lifecycle'
import { safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

/** GET ?days=7 → błędy widziane przez użytkowników (user_error_events), najnowsze najpierw, z nazwą firmy. */
export async function GET(request: NextRequest) {
  const guard = await requireSuperAdmin()
  if (guard.error) return guard.error
  const days = Math.min(90, Math.max(1, Number(request.nextUrl.searchParams.get('days')) || 7))
  const since = new Date(Date.now() - days * 86400000).toISOString()
  const supabase = createServiceRoleClient()
  const { data, error } = await supabase
    .from('user_error_events')
    .select('id, created_at, user_id, user_name, company_id, path, source, message, detail')
    .gte('created_at', since)
    .order('created_at', { ascending: false })
    .limit(1000)
  if (error) {
    const missing = /user_error_events/.test(error.message)
    return NextResponse.json(
      {
        success: false,
        error: missing
          ? 'Brak tabeli błędów – uruchom migrację 239-bledy-uzytkownikow.sql'
          : safeErrorText(error.message),
      },
      { status: missing ? 503 : 500 },
    )
  }
  const ids = [...new Set((data ?? []).map(r => r.company_id).filter(Boolean))] as string[]
  const names = new Map<string, string>()
  if (ids.length) {
    const { data: cs } = await supabase.from('companies').select('id, name').in('id', ids)
    for (const c of cs ?? []) names.set(c.id as string, (c.name as string) ?? '')
  }
  return NextResponse.json({
    success: true,
    errors: (data ?? []).map(r => ({
      ...r,
      company_name: r.company_id ? names.get(r.company_id) || 'firma usunięta' : null,
    })),
  })
}
