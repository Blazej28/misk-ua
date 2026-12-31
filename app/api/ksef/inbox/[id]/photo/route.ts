import { apiError } from '@/lib/http/api-errors'
import { canAccessCompany } from '@/lib/auth/company-access'
import { NextRequest, NextResponse, after } from 'next/server'
import { z } from 'zod'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { getRequestUser } from '@/lib/session'
import { checkCompanyIfClosed } from '@/lib/closing/check'
import { EditLine, setPhotoPayment, updatePhotoInvoice } from '@/lib/documents/photo-purchase'

export const dynamic = 'force-dynamic'

const Body = z.object({
  number: z.string().max(60).nullish(),
  issueDate: z.string().max(10).nullish(),
  sellerName: z.string().max(300).nullish(),
  sellerNip: z.string().max(20).nullish(),
  lines: z.array(EditLine).min(1).max(200),
})

/**
 * PUT /api/ksef/inbox/[id]/photo — poprawka faktury / paragonu ze zdjęcia (AI źle odczytało numer, sprzedawcę albo pozycje).
 * Przelicza kwoty i pozycje; opis (kategoria, projekt, płatność) zostaje. Faktur z KSeF nie można tak zmieniać.
 */
export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await getRequestUser()
  if (!user) return apiError(401, 'login')
  const { id } = await params
  const { data: inv } = await createServiceRoleClient()
    .from('ksef_imported_invoices')
    .select('id, company_id')
    .eq('id', id)
    .maybeSingle()
  if (!inv) return apiError(404, 'invoice_not_found')
  if (!(await canAccessCompany(user, inv.company_id, { permission: 'documents', write: true })))
    return apiError(403, 'forbidden')
  const parsed = Body.safeParse(await request.json().catch(() => null))
  if (!parsed.success)
    return NextResponse.json({ error: 'Sprawdź pozycje: nazwa, ilość i kwota są wymagane' }, { status: 400 })
  after(() => checkCompanyIfClosed(inv.company_id))
  const r = await updatePhotoInvoice(id, parsed.data)
  if ('error' in r) return NextResponse.json({ error: r.error }, { status: 400 })
  const { data: fresh } = await createServiceRoleClient()
    .from('ksef_imported_invoices')
    .select('*')
    .eq('id', id)
    .maybeSingle()
  return NextResponse.json({ invoice: fresh })
}

/**
 * POST /api/ksef/inbox/[id]/photo  { payment_method: 'cash' | 'card' | 'mobile' | 'transfer' }
 * Sposób zapłaty faktury / paragonu ze zdjęcia; karta / BLIK sprawdzane na wyciągu (brak → do zwrotu).
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await getRequestUser()
  if (!user) return apiError(401, 'login')
  const { id } = await params
  const { data: inv } = await createServiceRoleClient()
    .from('ksef_imported_invoices')
    .select('id, company_id')
    .eq('id', id)
    .maybeSingle()
  if (!inv) return apiError(404, 'invoice_not_found')
  if (!(await canAccessCompany(user, inv.company_id, { permission: 'documents', write: true })))
    return apiError(403, 'forbidden')
  const body = (await request.json().catch(() => ({}))) as { payment_method?: string }
  const m = body.payment_method
  if (m !== 'cash' && m !== 'card' && m !== 'mobile' && m !== 'transfer')
    return NextResponse.json({ error: 'Wybierz sposób zapłaty' }, { status: 400 })
  after(() => checkCompanyIfClosed(inv.company_id))
  const r = await setPhotoPayment(id, m)
  if ('error' in r) return NextResponse.json({ error: r.error }, { status: 400 })
  const { data: fresh } = await createServiceRoleClient()
    .from('ksef_imported_invoices')
    .select('*')
    .eq('id', id)
    .maybeSingle()
  return NextResponse.json({ invoice: fresh, refund: r.refund })
}
