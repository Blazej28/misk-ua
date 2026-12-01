import { NextRequest, NextResponse, after } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { getRequestUser, hasCompanyAccess } from '@/lib/session'
import { checkCompanyIfClosed } from '@/lib/closing/check'
import { markDescribed } from '@/lib/documents/photo-purchase'

export const dynamic = 'force-dynamic'

/**
 * POST /api/ksef/inbox/[id]/describe  { project_id?: string | null }
 * Fakturzystka (uprawnienie „Faktury”) zatwierdza opis faktury od pracownika. Z project_id: przypisuje
 * projekt (null = koszt ogólny firmy); bez pola: zostawia projekt, który już jest na fakturze.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await getRequestUser()
  if (!user) return NextResponse.json({ error: 'Zaloguj się ponownie' }, { status: 401 })
  const { id } = await params
  const { data: inv } = await createServiceRoleClient().from('ksef_imported_invoices').select('id, company_id').eq('id', id).maybeSingle()
  if (!inv) return NextResponse.json({ error: 'Nie znaleziono faktury' }, { status: 404 })
  if (!(await hasCompanyAccess(user.id, inv.company_id, user.role, 'invoices'))) {
    return NextResponse.json({ error: 'Opis zatwierdza osoba z uprawnieniem „Faktury” (fakturzystka albo właściciel)' }, { status: 403 })
  }
  const body = (await request.json().catch(() => ({}))) as { project_id?: string | null }
  const set = Object.prototype.hasOwnProperty.call(body, 'project_id')
  const r = await markDescribed(id, user.id, { set, id: set ? body.project_id || null : null })
  if ('error' in r) return NextResponse.json({ error: r.error }, { status: 400 })
  after(() => checkCompanyIfClosed(inv.company_id))
  const { data: fresh } = await createServiceRoleClient().from('ksef_imported_invoices').select('*').eq('id', id).maybeSingle()
  return NextResponse.json({ invoice: fresh })
}
