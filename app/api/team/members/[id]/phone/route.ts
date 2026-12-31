import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { forbidden, getTeamAccess } from '@/lib/team-server'
import { normalizePhone } from '@/lib/phone'
import { PHONE_T } from '@/lib/auth/auth-texts'
import {
  cancelPendingPhone,
  phoneTakenByOther,
  phoneVerificationRequired,
  startPhoneVerification,
} from '@/lib/whatsapp/phone-verify'
import { releaseDemoHolders } from '@/lib/whatsapp/phone-claims'

const STRONG = new Set(['company_owner', 'company_admin'])

/**
 * PUT /api/team/members/[id]/phone { phone } → numer WhatsApp konta osoby (users.phone).
 * Z tego numeru osoba pisze do aplikacji przez WhatsApp. Zmienić go może sama osoba, superadmin
 * albo właściciel/administrator, ale tylko gdy osoba należy wyłącznie do firm, którymi on zarządza
 * (żeby nikt nie podpiął swojego numeru do konta z dostępem do cudzej firmy).
 */
export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const body = (await request.json().catch(() => ({}))) as { phone?: unknown }
  const raw = typeof body.phone === 'string' ? body.phone.trim() : ''
  const phone = raw ? normalizePhone(raw) : null
  if (raw && !phone) {
    return NextResponse.json({ success: false, error: PHONE_T.invalid }, { status: 400 })
  }

  const supabase = createServiceRoleClient()
  const { data: member } = await supabase
    .from('company_users')
    .select('id, company_id, user_id')
    .eq('id', id)
    .maybeSingle()
  if (!member) return apiError(404, 'person_not_found')
  const { access, error } = await getTeamAccess(member.company_id)
  if (error) return error

  const isSelf = member.user_id === access.user.id
  // Numer konta superadmina daje na WhatsAppie tryb „SA” – zmienić go może tylko superadmin
  if (!isSelf && !access.isSuperAdmin) {
    const { data: target } = await supabase.from('users').select('role').eq('id', member.user_id).maybeSingle()
    if (target?.role === 'super_admin') return forbidden('Numer tego konta może zmienić tylko jego właściciel.')
  }
  if (!isSelf && !access.isSuperAdmin) {
    if (!access.canManage) return forbidden()
    const [{ data: theirs }, { data: mine }] = await Promise.all([
      supabase.from('company_users').select('company_id, role').eq('user_id', member.user_id),
      supabase.from('company_users').select('company_id, role').eq('user_id', access.user.id),
    ])
    const managed = new Set((mine ?? []).filter(r => STRONG.has(r.role)).map(r => r.company_id))
    // Numer właściciela zmienia tylko on sam (albo superadmin); administrator nie zmienia numeru innego administratora.
    // Inaczej administrator mógłby podpiąć swój telefon do konta właściciela i działać na WhatsAppie jako on (H-08).
    const theirRoles = new Set((theirs ?? []).map(r => r.role))
    const iAmOwnerOf = new Set((mine ?? []).filter(r => r.role === 'company_owner').map(r => r.company_id))
    if (theirRoles.has('company_owner')) {
      return forbidden('Numer właściciela firmy może zmienić tylko on sam albo superadmin.')
    }
    if ((theirs ?? []).some(r => r.role === 'company_admin' && !iAmOwnerOf.has(r.company_id))) {
      return forbidden('Numer administratora może zmienić tylko on sam, właściciel firmy albo superadmin.')
    }
    const outside = (theirs ?? []).some(r => !managed.has(r.company_id))
    if (outside) {
      return forbidden('Ta osoba ma dostęp także do innych firm. Numer może zmienić tylko ona sama albo superadmin.')
    }
  }

  if (phone) {
    const { data: cur } = await supabase.from('users').select('phone').eq('id', member.user_id).maybeSingle()
    if (normalizePhone(cur?.phone ?? '') === phone)
      return NextResponse.json({ success: true, phone: cur?.phone ?? phone, pending: null })
    // Numer czeka na potwierdzenie: osoba wysyła z tego telefonu na WhatsApp MiSKi „KOD 123456”
    // (bez tego ktoś mógłby wpisać cudzy numer i przejąć wiadomości tej osoby). Superadmin wpisuje od razu.
    if (phoneVerificationRequired() && !access.isSuperAdmin) {
      const r = await startPhoneVerification(member.user_id, phone, access.user.id, 'team')
      if (!r.ok) return NextResponse.json({ success: false, error: r.error }, { status: r.status })
      return NextResponse.json({ success: true, phone: cur?.phone ?? null, pending: r.pending })
    }
    if (await phoneTakenByOther(phone, member.user_id)) {
      return NextResponse.json({ success: false, error: PHONE_T.taken }, { status: 409 })
    }
  }

  await cancelPendingPhone(member.user_id).catch(() => undefined)
  if (phone) await releaseDemoHolders(phone, member.user_id)
  const { error: upErr } = await supabase
    .from('users')
    .update({ phone, updated_at: new Date().toISOString() })
    .eq('id', member.user_id)
  if (upErr) return NextResponse.json({ success: false, error: PHONE_T.saveFailed }, { status: 500 })
  return NextResponse.json({ success: true, phone, pending: null })
}
