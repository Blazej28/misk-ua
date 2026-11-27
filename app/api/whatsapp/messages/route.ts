import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { companyIdsForUser, jsonError, requireCompanyAccess, requireUser } from '@/lib/auth/company-access'
import { companiesWithModuleDisabled } from '@/lib/modules/server'
import { canSeeOthersWhatsApp, ownWhatsAppPhones } from '@/lib/whatsapp/visibility'

export const dynamic = 'force-dynamic'

/**
 * GET /api/whatsapp/messages?companyId=…
 * Wiadomości WhatsApp firmy + osoby z tej firmy (do podpisania nadawców).
 * Zastępuje bezpośrednie odczyty tabel z przeglądarki kluczem anon.
 * Bez companyId: superadmin dostaje wszystko, pozostali – swoje firmy.
 * Prywatność: każdy dostaje tylko swoją rozmowę (wiadomości z własnego numeru). Cudze widzi tylko superadmin
 * w trybie superadmina (firma, której nie jest członkiem, albo widok wszystkich firm).
 */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('companyId')
  let ids: string[] | null
  let viewer: { id: string; isSuperAdmin: boolean }
  if (companyId) {
    const g = await requireCompanyAccess(companyId, { module: 'whatsapp' })
    if (g.error) return g.error
    ids = [companyId]
    viewer = { id: g.access.user.id, isSuperAdmin: g.access.isSuperAdmin }
  } else {
    const u = await requireUser()
    if (u.error) return u.error
    viewer = { id: u.user.id, isSuperAdmin: u.user.role === 'super_admin' }
    ids = await companyIdsForUser(u.user)
    // Firmy z wyłączonym modułem WhatsApp nie pokazują się na wspólnej liście
    if (ids && ids.length) {
      const off = await companiesWithModuleDisabled(ids, 'whatsapp')
      ids = ids.filter(id => !off.has(id))
    }
  }
  if (ids && ids.length === 0) return NextResponse.json({ success: true, messages: [], users: [], companyUsers: [] })

  const supabase = createServiceRoleClient()
  let q = supabase.from('whatsapp_messages').select('*').order('created_at', { ascending: true }).limit(2000)
  if (ids) q = q.in('company_id', ids)
  if (!(await canSeeOthersWhatsApp(viewer.id, viewer.isSuperAdmin, companyId))) {
    const phones = await ownWhatsAppPhones(viewer.id)
    if (!phones.length) return NextResponse.json({ success: true, messages: [], users: [], companyUsers: [] })
    q = q.in('user_phone', phones)
  }
  const { data: messages, error } = await q
  if (error) return jsonError(500, 'Nie udało się pobrać wiadomości')

  let cuQ = supabase.from('company_users').select('id, user_id, company_id, role')
  if (ids) cuQ = cuQ.in('company_id', ids)
  const { data: companyUsers } = await cuQ
  const userIds = [...new Set((companyUsers ?? []).map(c => c.user_id))]
  const { data: users } = userIds.length
    ? await supabase.from('users').select('id, name, email, phone, role').in('id', userIds)
    : { data: [] }

  return NextResponse.json(
    { success: true, messages: messages ?? [], users: users ?? [], companyUsers: companyUsers ?? [] },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}
