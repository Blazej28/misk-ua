import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { getSessionUser } from '@/lib/session'

export const dynamic = 'force-dynamic'

async function load(token: string) {
  if (!token || token.length < 20) return null
  const { data } = await createServiceRoleClient()
    .from('protocol_writers')
    .select('id, company_id, user_id, name, email, status, companies!inner(name, deleted_at)')
    .eq('token', token)
    .is('companies.deleted_at', null)
    .maybeSingle()
  return data as unknown as { id: string; company_id: string; user_id: string | null; name: string; email: string | null; status: string; companies: { name: string } } | null
}

/** GET /api/protokolant/zaproszenie/[token] — podgląd zaproszenia protokolanta (bez logowania). */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const w = await load(token)
  if (!w || w.status !== 'invited') return NextResponse.json({ error: 'Zaproszenie wygasło albo zostało już użyte' }, { status: 404 })
  const user = await getSessionUser()
  return NextResponse.json(
    { company: w.companies.name, name: w.name, email: w.email, logged_in_as: user?.email ?? null },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}

/** POST — przyjęcie zaproszenia przez zalogowaną osobę: staje się protokolantem firmy (bez dostępu do jej danych). */
export async function POST(_request: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const user = await getSessionUser()
  if (!user) return NextResponse.json({ error: 'Zaloguj się, żeby przyjąć zaproszenie' }, { status: 401 })
  const w = await load(token)
  if (!w || w.status !== 'invited') return NextResponse.json({ error: 'Zaproszenie wygasło albo zostało już użyte' }, { status: 404 })
  const supabase = createServiceRoleClient()
  // Ta sama osoba zaproszona drugi raz do tej samej firmy: zostaje jeden aktywny wpis
  const { data: existing } = await supabase
    .from('protocol_writers')
    .select('id')
    .eq('company_id', w.company_id)
    .eq('user_id', user.id)
    .eq('status', 'active')
    .maybeSingle()
  if (existing) {
    await supabase.from('protocol_writers').update({ status: 'revoked', token: null }).eq('id', w.id)
    return NextResponse.json({ ok: true, company: w.companies.name })
  }
  const { data, error } = await supabase
    .from('protocol_writers')
    .update({ user_id: user.id, status: 'active', token: null, accepted_at: new Date().toISOString() })
    .eq('id', w.id)
    .eq('status', 'invited')
    .select('id')
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  if (!data?.length) return NextResponse.json({ error: 'Zaproszenie zostało już użyte' }, { status: 409 })
  return NextResponse.json({ ok: true, company: w.companies.name })
}
