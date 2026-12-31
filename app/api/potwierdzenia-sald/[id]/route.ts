import { NextRequest, NextResponse } from 'next/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { todayWarsaw } from '@/lib/hr/contract-period'
import {
  BalanceError,
  deleteConfirmation,
  letterFileName,
  loadConfirmation,
  readLetter,
  saveAnswer,
} from '@/lib/salda/server'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { isAccountantFor } from '@/lib/tax/access'
import { isTeamAdminRole } from '@/lib/team'

export const maxDuration = 60
export const dynamic = 'force-dynamic'
type Ctx = { params: Promise<{ id: string }> }

const bad = (error: string, status = 400) =>
  NextResponse.json({ error }, { status, headers: { 'Cache-Control': 'no-store' } })
const fail = (e: unknown) =>
  e instanceof BalanceError ? bad(e.message, e.status) : bad(safeErrorText(e), safeErrorStatus(e))

async function guard(companyId: string | null) {
  const g = await requireCompanyAccess(companyId, { permission: 'finance', write: true })
  if (g.error) return g.error
  return isTeamAdminRole(g.access.role) || isAccountantFor(g.access)
    ? null
    : bad('Salda potwierdza właściciel, administrator albo księgowa.', 403)
}

/** GET /api/potwierdzenia-sald/[id]?company_id – pismo PDF. */
export async function GET(request: NextRequest, { params }: Ctx) {
  const companyId = request.nextUrl.searchParams.get('company_id')
  const g = await requireCompanyAccess(companyId, { permission: 'finance' })
  if (g.error) return g.error
  try {
    const row = await loadConfirmation(companyId!, (await params).id)
    if (!row) return bad('Nie ma takiego pisma.', 404)
    const bytes = await readLetter(createServiceRoleClient(), row)
    return new NextResponse(bytes as BodyInit, {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `inline; filename="${letterFileName(row)}"`,
        'Cache-Control': 'private, no-store',
      },
    })
  } catch (e) {
    return fail(e)
  }
}

/** PATCH { company_id, status: 'agreed' | 'disagreed' | 'open', their_net, note, date } – odpowiedź kontrahenta. */
export async function PATCH(request: NextRequest, { params }: Ctx) {
  const b = (await request.json().catch(() => null)) as Record<string, unknown> | null
  const companyId = typeof b?.company_id === 'string' ? b.company_id : null
  const denied = await guard(companyId)
  if (denied) return denied
  const status = b!.status
  if (status !== 'agreed' && status !== 'disagreed' && status !== 'open') return bad('Nieprawidłowy status')
  const theirs = b!.their_net == null || b!.their_net === '' ? null : Number(b!.their_net)
  if (theirs !== null && !(Math.abs(theirs) < 1e12)) return bad('Nieprawidłowa kwota')
  try {
    const row = await saveAnswer(companyId!, (await params).id, {
      status,
      theirNet: status === 'disagreed' ? theirs : null,
      note: typeof b!.note === 'string' ? b!.note.trim().slice(0, 600) || null : null,
      date: todayWarsaw(),
    })
    return NextResponse.json({ row })
  } catch (e) {
    return fail(e)
  }
}

/** DELETE ?company_id – usuwa wpis z rejestru (można cofnąć w Historii działań). */
export async function DELETE(request: NextRequest, { params }: Ctx) {
  const companyId = request.nextUrl.searchParams.get('company_id')
  const denied = await guard(companyId)
  if (denied) return denied
  try {
    const id = (await params).id
    if (!(await loadConfirmation(companyId!, id))) return bad('Nie ma takiego pisma.', 404)
    await deleteConfirmation(companyId!, id)
    return NextResponse.json({ success: true })
  } catch (e) {
    return fail(e)
  }
}
