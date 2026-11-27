import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireUser } from '@/lib/auth/company-access'
import { normalizePhone, phoneVariants } from '@/lib/phone'

export const dynamic = 'force-dynamic'

/** GET /api/me/phone → numer WhatsApp zalogowanego konta. */
export async function GET() {
  const u = await requireUser()
  if (u.error) return u.error
  const { data } = await createServiceRoleClient().from('users').select('phone').eq('id', u.user.id).maybeSingle()
  return NextResponse.json({ phone: data?.phone ?? null }, { headers: { 'Cache-Control': 'no-store' } })
}

/** PUT /api/me/phone { phone } → zmienia własny numer WhatsApp (pusty = usuń). */
export async function PUT(request: NextRequest) {
  const u = await requireUser()
  if (u.error) return u.error
  const body = (await request.json().catch(() => ({}))) as { phone?: unknown }
  const raw = typeof body.phone === 'string' ? body.phone.trim() : ''
  const phone = raw ? normalizePhone(raw) : null
  if (raw && !phone) return NextResponse.json({ error: 'Nieprawidłowy numer. Wpisz np. +48 600 123 456' }, { status: 400 })
  const supabase = createServiceRoleClient()
  // Superadmin może mieć ten sam numer co swoje konto klienta (tryb „SA …” na WhatsAppie działa tylko dla konta superadmina)
  if (phone && u.user.role !== 'super_admin') {
    const { data: taken } = await supabase.from('users').select('id').in('phone', phoneVariants(phone)).neq('id', u.user.id).limit(1)
    if (taken && taken.length > 0) {
      return NextResponse.json({ error: 'Ten numer jest już przypisany do innego konta' }, { status: 409 })
    }
  }
  const { error } = await supabase.from('users').update({ phone, updated_at: new Date().toISOString() }).eq('id', u.user.id)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ phone })
}
