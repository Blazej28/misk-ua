import { NextRequest, NextResponse } from 'next/server'
import { requireUser } from '@/lib/auth/company-access'
import { decidePhoneClaim } from '@/lib/whatsapp/phone-claims'
import { PHONE_T } from '@/lib/auth/auth-texts'

export const dynamic = 'force-dynamic'

/**
 * POST /api/me/phone-claims/[id] { decision: 'approve' | 'reject' }
 * Właściciel numeru decyduje: „to ja – przenieś numer na tamto konto” albo „to nie ja – odrzuć”.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const u = await requireUser()
  if (u.error) return u.error
  const { id } = await params
  const body = (await request.json().catch(() => ({}))) as { decision?: unknown }
  const decision = body.decision === 'approve' || body.decision === 'reject' ? body.decision : null
  if (!decision) return NextResponse.json({ error: PHONE_T.claimGone }, { status: 400 })
  const r = await decidePhoneClaim(id, decision, { ownerUserId: u.user.id })
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: 409 })
  return NextResponse.json({ ok: true })
}
