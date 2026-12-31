import { noteSuperAdminReads } from '@/lib/auth/superadmin-audit'
import { NextRequest, NextResponse } from 'next/server'
import { firstRows, listLimit, allRows } from '@/lib/supabase/fetch-all'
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
  let viewer: { id: string; name?: string | null; isSuperAdmin: boolean }
  if (companyId) {
    const g = await requireCompanyAccess(companyId, { module: 'whatsapp' })
    if (g.error) return g.error
    ids = [companyId]
    viewer = { id: g.access.user.id, isSuperAdmin: g.access.isSuperAdmin }
  } else {
    const u = await requireUser()
    if (u.error) return u.error
    viewer = { id: u.user.id, name: u.user.name, isSuperAdmin: u.user.role === 'super_admin' }
    ids = await companyIdsForUser(u.user)
    // Firmy z wyłączonym modułem WhatsApp nie pokazują się na wspólnej liście
    if (ids && ids.length) {
      const off = await companiesWithModuleDisabled(ids, 'whatsapp')
      ids = ids.filter(id => !off.has(id))
    }
  }
  if (ids && ids.length === 0) return NextResponse.json({ success: true, messages: [], users: [], companyUsers: [] })

  const supabase = createServiceRoleClient()
  // Najnowsze: rosnąco baza oddawała 1000 NAJSTARSZYCH, więc w większej firmie nowe wiadomości nie dochodziły do ekranu
  let q = supabase.from('whatsapp_messages').select('*').order('created_at', { ascending: false })
  if (ids) q = q.in('company_id', ids)
  if (!(await canSeeOthersWhatsApp(viewer.id, viewer.isSuperAdmin, companyId))) {
    const phones = await ownWhatsAppPhones(viewer.id)
    if (!phones.length) return NextResponse.json({ success: true, messages: [], users: [], companyUsers: [] })
    q = q.in('user_phone', phones)
  }
  const { data: messages, error, more } = await firstRows(q, listLimit(request.nextUrl.searchParams.get('limit'), 1000))
  if (error) return jsonError(500, 'Nie udało się pobrać wiadomości')
  // Widok jednej firmy zapisał już requireCompanyAccess; tu lista ze wszystkich firm
  if (!companyId && viewer.isSuperAdmin)
    await noteSuperAdminReads(
      { ...viewer, role: 'super_admin' },
      messages.map(m => m.company_id),
      'whatsapp',
    )

  let cuQ = supabase.from('company_users').select('id, user_id, company_id, role')
  if (ids) cuQ = cuQ.in('company_id', ids)
  const { data: companyUsers } = await allRows(cuQ)
  const userIds = [...new Set((companyUsers ?? []).map(c => c.user_id))]
  const { data: users } = userIds.length
    ? await supabase.from('users').select('id, name, email, phone, role').in('id', userIds)
    : { data: [] }

  return NextResponse.json(
    {
      success: true, // Rosnąco jak w rozmowie; z surowej treści od Meta ekran potrzebuje tylko znacznika głosówki
      messages: messages
        .reverse()
        .map(m => ({ ...m, raw_payload: m.raw_payload?.voice ? { voice: m.raw_payload.voice } : null })),
      more,
      users: users ?? [],
      companyUsers: companyUsers ?? [],
    },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}
