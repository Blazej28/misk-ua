import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { jsonError, requireSuperAdminUser } from '@/lib/auth/company-access'
import { cleanKnowledge } from '@/lib/si-msk/knowledge-core'

export const dynamic = 'force-dynamic'

/**
 * Baza wiedzy MiSKI (tylko superadmin):
 * GET – lista wpisów; POST { question, answer, company_id? } – nowy wpis;
 * PATCH { id, question?, answer?, active? } – zmiana; DELETE ?id= – usunięcie.
 */
export async function GET() {
  const g = await requireSuperAdminUser()
  if (g.error) return g.error
  const { data, error } = await createServiceRoleClient()
    .from('miska_knowledge')
    .select('id, question, answer, company_id, active, source_answer_id, created_at, companies:company_id (name)')
    .order('created_at', { ascending: false })
    .limit(500)
  if (error) {
    if (error.code === 'PGRST205' || error.code === '42P01') return jsonError(503, 'Brak tabeli wiedzy MiSKI (migracja 104)')
    return jsonError(500, 'Błąd bazy')
  }
  return NextResponse.json({ success: true, items: data ?? [] }, { headers: { 'Cache-Control': 'no-store' } })
}

export async function POST(request: NextRequest) {
  const g = await requireSuperAdminUser()
  if (g.error) return g.error
  const parsed = cleanKnowledge(await request.json().catch(() => null))
  if ('error' in parsed) return jsonError(400, parsed.error)
  const { data, error } = await createServiceRoleClient()
    .from('miska_knowledge')
    .insert({ ...parsed, created_by: g.user.id })
    .select('id')
    .single()
  if (error) return jsonError(500, 'Nie udało się zapisać wiedzy')
  return NextResponse.json({ success: true, id: data.id })
}

export async function PATCH(request: NextRequest) {
  const g = await requireSuperAdminUser()
  if (g.error) return g.error
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
  const id = typeof body?.id === 'string' ? body.id : ''
  if (!/^[0-9a-f-]{36}$/.test(id)) return jsonError(400, 'Brak id')
  const patch: Record<string, unknown> = { updated_at: new Date().toISOString() }
  if (typeof body?.active === 'boolean') patch.active = body.active
  if (body?.question !== undefined || body?.answer !== undefined) {
    const parsed = cleanKnowledge({ question: body?.question, answer: body?.answer })
    if ('error' in parsed) return jsonError(400, parsed.error)
    patch.question = parsed.question
    patch.answer = parsed.answer
  }
  const { error } = await createServiceRoleClient().from('miska_knowledge').update(patch).eq('id', id)
  if (error) return jsonError(500, 'Nie udało się zapisać')
  return NextResponse.json({ success: true })
}

export async function DELETE(request: NextRequest) {
  const g = await requireSuperAdminUser()
  if (g.error) return g.error
  const id = request.nextUrl.searchParams.get('id') ?? ''
  if (!/^[0-9a-f-]{36}$/.test(id)) return jsonError(400, 'Brak id')
  const { error } = await createServiceRoleClient().from('miska_knowledge').delete().eq('id', id)
  if (error) return jsonError(500, 'Nie udało się usunąć')
  return NextResponse.json({ success: true })
}
