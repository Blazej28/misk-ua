import { NextRequest, NextResponse } from 'next/server'
import { jsonError } from '@/lib/auth/company-access'
import { requireThreadMember } from '@/lib/messages/access'
import { caseRoles, isCaseStaff, isCaseStatus } from '@/lib/messages/case-core'
import { loadCase, runCaseAction, type CaseAction } from '@/lib/messages/cases'

export const dynamic = 'force-dynamic'

/**
 * PATCH /api/messages/threads/{id}/case – sprawa klienta (tylko księgowa tej firmy, uczestniczka rozmowy):
 *   { action: 'take_over' }  – przejęcie rozmowy (MiSKa przestaje odpowiadać temu klientowi),
 *   { action: 'release' }    – oddanie rozmowy MiSCe,
 *   { action: 'status', status: 'new'|'waiting_accountant'|'in_progress'|'answered'|'closed' },
 *   { action: 'move', companyId } – przeniesienie do innej firmy klienta, którą księgowa też obsługuje.
 */
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const g = await requireThreadMember(id)
  if (g.error) return g.error
  const { access } = g
  if (!isCaseStaff(caseRoles(access), access.isSuperAdmin)) return jsonError(403, 'Sprawami klientów zarządza księgowa')
  const c = await loadCase(id)
  if (!c?.case_status) return jsonError(404, 'Ta rozmowa nie jest sprawą klienta')
  if (c.client_user_id === access.user.id) return jsonError(403, 'To Twoja sprawa jako klienta')

  const body = await request.json().catch(() => null)
  let action: CaseAction | null = null
  if (body?.action === 'take_over' || body?.action === 'release') action = { action: body.action }
  else if (body?.action === 'status' && isCaseStatus(body.status)) action = { action: 'status', status: body.status }
  else if (body?.action === 'move' && typeof body.companyId === 'string' && /^[0-9a-f-]{36}$/.test(body.companyId))
    action = { action: 'move', companyId: body.companyId }
  if (!action) return jsonError(400, 'Nieprawidłowa operacja')

  const r = await runCaseAction(c, action, { id: access.user.id, name: access.user.name || access.user.email })
  if (!r.ok) return jsonError(r.status, r.error)
  return NextResponse.json({ success: true })
}
