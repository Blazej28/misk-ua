import { NextRequest, NextResponse } from 'next/server'
import { getSessionUser } from '@/lib/session'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { attachClientToReferrer, attachableCompanies, referrerInfo } from '@/lib/referral-program/welcome'

/**
 * Link polecający /p/KOD:
 *  GET  – kto poleca (imię i nazwisko, biuro) dla strony powitalnej i formularza rejestracji (bez logowania),
 *  POST – zalogowany Właściciel/Administrator przypina swoją firmę do polecającej księgowej { companyId }.
 */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params
  const info = await referrerInfo(code).catch(() => null)
  if (!info) return NextResponse.json({ valid: false }, { status: 404 })
  return NextResponse.json(
    { valid: true, name: info.name, officeName: info.officeName, isOffice: info.isOffice },
    { headers: { 'Cache-Control': 'private, max-age=60' } },
  )
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ code: string }> }) {
  const user = await getSessionUser()
  if (!user) return NextResponse.json({ error: 'Zaloguj się' }, { status: 401 })
  if (user.previewBy) return NextResponse.json({ error: 'Podgląd jako użytkownik – tylko odczyt' }, { status: 403 })
  const { code } = await params
  const body = (await req.json().catch(() => ({}))) as { companyId?: unknown }
  const companyId = typeof body.companyId === 'string' ? body.companyId : ''
  const db = createServiceRoleClient()
  const info = await referrerInfo(code, db)
  if (!info?.isOffice) return NextResponse.json({ error: 'Ten link nie należy do biura rachunkowego' }, { status: 400 })
  const companies = await attachableCompanies(user.id, info.userId, db)
  const company = companies.find(c => c.id === companyId)
  if (!company)
    return NextResponse.json(
      { error: 'Firmę do biura może przypiąć tylko jej Właściciel albo Administrator' },
      { status: 403 },
    )
  const r = await attachClientToReferrer({
    referrer: info,
    companyId: company.id,
    companyName: company.name,
    clientUserId: user.id,
    clientName: user.name ?? user.email ?? '',
    db,
  })
  if (!r.attached)
    return NextResponse.json(
      { error: r.error === 'self' ? 'To Twój własny link' : 'Nie udało się przypiąć firmy. Spróbuj ponownie.' },
      { status: r.error === 'self' ? 400 : 500 },
    )
  return NextResponse.json({ success: true, already: !!r.already })
}
