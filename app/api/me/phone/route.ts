import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireUser } from '@/lib/auth/company-access'
import { normalizePhone } from '@/lib/phone'
import { PHONE_T } from '@/lib/auth/auth-texts'
import { cancelPendingPhone, pendingPhoneFor, phoneTakenByOther, phoneVerificationRequired, startPhoneVerification } from '@/lib/whatsapp/phone-verify'

export const dynamic = 'force-dynamic'

/** GET /api/me/phone → numer WhatsApp zalogowanego konta i numer czekający na potwierdzenie kodem. */
export async function GET() {
  const u = await requireUser()
  if (u.error) return u.error
  const [{ data }, pending] = await Promise.all([
    createServiceRoleClient().from('users').select('phone').eq('id', u.user.id).maybeSingle(),
    pendingPhoneFor(u.user.id).catch(() => null),
  ])
  return NextResponse.json({ phone: data?.phone ?? null, pending }, { headers: { 'Cache-Control': 'no-store' } })
}

/**
 * PUT /api/me/phone { phone } → nowy numer WhatsApp (pusty = usuń).
 * Gdy WhatsApp działa, numer czeka na potwierdzenie: z tego telefonu trzeba wysłać na WhatsApp MiSKI „KOD 123456”
 * (odpowiedź { pending }); dopiero wtedy trafia do konta. Bez WhatsAppa zapisuje się od razu.
 */
export async function PUT(request: NextRequest) {
  const u = await requireUser()
  if (u.error) return u.error
  const body = (await request.json().catch(() => ({}))) as { phone?: unknown }
  const raw = typeof body.phone === 'string' ? body.phone.trim() : ''
  const phone = raw ? normalizePhone(raw) : null
  if (raw && !phone) return NextResponse.json({ error: PHONE_T.invalid }, { status: 400 })
  const supabase = createServiceRoleClient()

  if (phone) {
    const { data: cur } = await supabase.from('users').select('phone').eq('id', u.user.id).maybeSingle()
    if (normalizePhone(cur?.phone ?? '') === phone) {
      await cancelPendingPhone(u.user.id).catch(() => undefined)
      return NextResponse.json({ phone: cur?.phone ?? phone, pending: null })
    }
    if (phoneVerificationRequired()) {
      const r = await startPhoneVerification(u.user.id, phone, u.user.id)
      if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status })
      return NextResponse.json({ phone: cur?.phone ?? null, pending: r.pending })
    }
    if (await phoneTakenByOther(phone, u.user.id)) return NextResponse.json({ error: PHONE_T.taken }, { status: 409 })
  }

  await cancelPendingPhone(u.user.id).catch(() => undefined)
  const { error } = await supabase.from('users').update({ phone, updated_at: new Date().toISOString() }).eq('id', u.user.id)
  if (error) return NextResponse.json({ error: PHONE_T.saveFailed }, { status: 500 })
  return NextResponse.json({ phone, pending: null })
}

/** DELETE /api/me/phone → anuluje numer czekający na potwierdzenie (obecny numer zostaje). */
export async function DELETE() {
  const u = await requireUser()
  if (u.error) return u.error
  await cancelPendingPhone(u.user.id).catch(() => undefined)
  return NextResponse.json({ ok: true })
}
