import { apiError } from '@/lib/http/api-errors'
import { publicLinkLimited } from '@/lib/security/ip-rate-limit'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { runConnectAction } from '@/lib/ksef/client-connect'

export const maxDuration = 60

/**
 * POST /api/ksef/auth/link/[sessionId] – to samo okno „Połącz z KSeF” na linku dla klienta
 * (bez logowania do aplikacji). Zabezpieczenie: losowy, ważny 24 h identyfikator sesji
 * z ksef_auth_sessions (tworzy go /api/ksef/auth/generate-link). Firma i NIP pochodzą z sesji.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = await params
  if (!/^[A-Za-z0-9_-]{16,128}$/.test(sessionId ?? '')) return apiError(400, 'invalid_link')
  if (await publicLinkLimited('ksef-link', sessionId, request.headers))
    return NextResponse.json({ error: 'Za dużo prób. Spróbuj za godzinę.' }, { status: 429 })
  const supabase = createServiceRoleClient()
  const { data: session } = await supabase
    .from('ksef_auth_sessions')
    .select('id, company_id, nip, status, expires_at')
    .eq('session_id', sessionId)
    .maybeSingle()
  if (!session) return NextResponse.json({ error: 'Link nie istnieje' }, { status: 404 })
  if (new Date(session.expires_at).getTime() < Date.now())
    return NextResponse.json({ error: 'Link wygasł – poproś biuro o nowy' }, { status: 410 })
  if (session.status === 'authorized')
    return NextResponse.json({ error: 'Ta firma jest już połączona z KSeF przez ten link' }, { status: 409 })
  const nip = String(session.nip ?? '').replace(/\D/g, '')
  if (nip.length !== 10) return NextResponse.json({ error: 'Firma nie ma poprawnego NIP' }, { status: 400 })

  const body = await request.json().catch(() => ({}))
  const r = await runConnectAction(body, session.company_id, nip, { id: null, name: 'Klient (link „Połącz z KSeF”)' })
  if (r.body?.done && r.body?.connected) {
    await supabase
      .from('ksef_auth_sessions')
      .update({ status: 'authorized', completed_at: new Date().toISOString() })
      .eq('id', session.id)
  }
  return NextResponse.json(r.body, { status: r.status, headers: { 'Cache-Control': 'no-store' } })
}
