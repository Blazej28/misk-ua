import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { forbidden, getTeamAccess } from '@/lib/team-server'
import { normalizePhone, phoneVariants } from '@/lib/phone'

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
    return NextResponse.json({ success: false, error: 'Nieprawidłowy numer. Wpisz np. +48 600 123 456' }, { status: 400 })
  }

  const supabase = createServiceRoleClient()
  const { data: member } = await supabase.from('company_users').select('id, company_id, user_id').eq('id', id).maybeSingle()
  if (!member) return NextResponse.json({ success: false, error: 'Nie znaleziono osoby' }, { status: 404 })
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
      supabase.from('company_users').select('company_id').eq('user_id', member.user_id),
      supabase.from('company_users').select('company_id, role').eq('user_id', access.user.id),
    ])
    const managed = new Set((mine ?? []).filter(r => STRONG.has(r.role)).map(r => r.company_id))
    const outside = (theirs ?? []).some(r => !managed.has(r.company_id))
    if (outside) {
      return forbidden('Ta osoba ma dostęp także do innych firm. Numer może zmienić tylko ona sama albo superadmin.')
    }
  }

  if (phone) {
    const { data: taken } = await supabase
      .from('users')
      .select('id')
      .in('phone', phoneVariants(phone))
      .neq('id', member.user_id)
      .limit(1)
    if (taken && taken.length > 0) {
      return NextResponse.json(
        { success: false, error: 'Ten numer jest już przypisany do innego konta. Jeden numer WhatsApp = jedno konto.' },
        { status: 409 },
      )
    }
  }

  const { error: upErr } = await supabase
    .from('users')
    .update({ phone, updated_at: new Date().toISOString() })
    .eq('id', member.user_id)
  if (upErr) return NextResponse.json({ success: false, error: upErr.message }, { status: 500 })
  return NextResponse.json({ success: true, phone })
}
