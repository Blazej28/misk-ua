import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { jsonError, requireCompanyAccess } from '@/lib/auth/company-access'
import { canUseSiMsk, SI_MSK_FORBIDDEN } from '@/lib/si-msk/scope'
import { cleanHistory, HISTORY_TTL_MS } from '@/lib/si-msk/chat-history-core'

export const dynamic = 'force-dynamic'

/**
 * Historia rozmowy z MiSKą w aplikacji (24 h, osobno dla osoby i firmy; migracja 131).
 * GET – wiadomości z ostatnich 24 h, PUT { companyId, messages } – zapis, DELETE – „Nowa rozmowa”.
 * Brak tabeli nie psuje czatu: GET zwraca pustą listę, zapis jest pomijany.
 * W podglądzie „jako użytkownik” superadmin tylko czyta (nie zmienia historii tej osoby).
 */

async function guard(companyId: string | null) {
  const g = await requireCompanyAccess(companyId, { module: 'si_msk', write: false })
  if (g.error) return g
  if (!canUseSiMsk(g.access.role, g.access.isSuperAdmin)) return { error: jsonError(403, SI_MSK_FORBIDDEN) }
  return g
}

const noStore = { headers: { 'Cache-Control': 'no-store' } }

export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('companyId')
  const g = await guard(companyId)
  if (g.error) return g.error
  const { data, error } = await createServiceRoleClient()
    .from('miska_chat_history')
    .select('messages')
    .eq('user_id', g.access.user.id)
    .eq('company_id', companyId!)
    .maybeSingle()
  if (error) console.error('[si-msk] historia odczyt:', error.code)
  return NextResponse.json({ success: true, messages: cleanHistory(data?.messages) }, noStore)
}

export async function PUT(request: NextRequest) {
  const body = await request.json().catch(() => null)
  const companyId = typeof body?.companyId === 'string' ? body.companyId : null
  const g = await guard(companyId)
  if (g.error) return g.error
  if (g.access.previewBy) return NextResponse.json({ success: true, saved: false }, noStore)
  const messages = cleanHistory(body?.messages)
  const supabase = createServiceRoleClient()
  const { error } = messages.length
    ? await supabase
        .from('miska_chat_history')
        .upsert(
          { user_id: g.access.user.id, company_id: companyId!, messages, updated_at: new Date().toISOString() },
          { onConflict: 'user_id,company_id' },
        )
    : await supabase.from('miska_chat_history').delete().eq('user_id', g.access.user.id).eq('company_id', companyId!)
  if (error) {
    console.error('[si-msk] historia zapis:', error.code)
    return NextResponse.json({ success: true, saved: false }, noStore)
  }
  // sprzątanie: rozmowy nieruszane od ponad 24 h (wszystkie wiadomości w nich już wygasły)
  await supabase
    .from('miska_chat_history')
    .delete()
    .lt('updated_at', new Date(Date.now() - HISTORY_TTL_MS).toISOString())
    .then(({ error: e }) => e && console.error('[si-msk] historia sprzątanie:', e.code))
  return NextResponse.json({ success: true, saved: true }, noStore)
}

export async function DELETE(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('companyId')
  const g = await guard(companyId)
  if (g.error) return g.error
  if (g.access.previewBy) return NextResponse.json({ success: true }, noStore)
  const { error } = await createServiceRoleClient()
    .from('miska_chat_history')
    .delete()
    .eq('user_id', g.access.user.id)
    .eq('company_id', companyId!)
  if (error) console.error('[si-msk] historia usunięcie:', error.code)
  return NextResponse.json({ success: true }, noStore)
}
