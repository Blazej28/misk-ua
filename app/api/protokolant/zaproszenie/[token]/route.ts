import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { getSessionUser } from '@/lib/session'
import { acceptWriterInvite } from '@/lib/invoicing/site-protocols-server'

export const dynamic = 'force-dynamic'

async function load(token: string) {
  if (!token || token.length < 20) return null
  const { data } = await createServiceRoleClient()
    .from('protocol_writers')
    .select('id, company_id, user_id, name, email, status, companies!inner(name, deleted_at)')
    .eq('token', token)
    .is('companies.deleted_at', null)
    .maybeSingle()
  return data as unknown as {
    id: string
    company_id: string
    user_id: string | null
    name: string
    email: string | null
    status: string
    companies: { name: string }
  } | null
}

/** GET /api/protokolant/zaproszenie/[token] — podgląd zaproszenia protokolanta (bez logowania). */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const w = await load(token)
  if (!w || w.status !== 'invited')
    return NextResponse.json({ error: 'Zaproszenie wygasło albo zostało już użyte' }, { status: 404 })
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
  if (!w || w.status !== 'invited')
    return NextResponse.json({ error: 'Zaproszenie wygasło albo zostało już użyte' }, { status: 404 })
  const r = await acceptWriterInvite(w.id, w.company_id, user.id)
  if ('error' in r) return NextResponse.json({ error: r.error }, { status: r.status })
  return NextResponse.json({ ok: true, company: w.companies.name })
}
