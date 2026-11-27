import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { getSessionUser } from '@/lib/session'
import { acceptWriterInvite } from '@/lib/invoicing/site-protocols-server'

export const dynamic = 'force-dynamic'

/**
 * POST /api/protokolant/invitations/[id] { action: 'accept' | 'decline' } — zaproszenie protokolanta wysłane
 * na adres e-mail zalogowanej osoby (bez otwierania linku). Działa tylko dla zaproszenia na jej własny adres.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const user = await getSessionUser()
  if (!user) return NextResponse.json({ error: 'Zaloguj się ponownie' }, { status: 401 })
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: 'Nie znaleziono zaproszenia' }, { status: 404 })
  const supabase = createServiceRoleClient()
  const { data: w } = await supabase.from('protocol_writers').select('id, company_id, email, status, user_id').eq('id', id).maybeSingle()
  const mine = !!w && w.status === 'invited' && !w.user_id && !!w.email && w.email.toLowerCase() === (user.email ?? '').trim().toLowerCase()
  if (!mine) return NextResponse.json({ error: 'Nie znaleziono zaproszenia' }, { status: 404 })
  const body = (await request.json().catch(() => ({}))) as { action?: string }
  if (body.action === 'decline') {
    await supabase.from('protocol_writers').update({ status: 'revoked', token: null }).eq('id', id).eq('status', 'invited')
    return NextResponse.json({ ok: true })
  }
  const r = await acceptWriterInvite(w!.id as string, w!.company_id as string, user.id)
  if ('error' in r) return NextResponse.json({ error: r.error }, { status: r.status })
  return NextResponse.json({ ok: true })
}
