import { apiError } from '@/lib/http/api-errors'
import { canAccessCompany } from '@/lib/auth/company-access'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { getRequestUser } from '@/lib/session'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { autoLinkRelated, findReferencedAll, relatedView } from '@/lib/ksef/related-invoice'

export const dynamic = 'force-dynamic'

const COLS =
  'id, company_id, subject_type, seller_nip, seller_name, invoice_number, issue_date, notes, ai_description, xml_content, related_invoice_set_at'

async function load(id: string) {
  const supabase = createServiceRoleClient()
  const { data, error } = await supabase.from('ksef_imported_invoices').select(COLS).eq('id', id).maybeSingle()
  // Baza bez migracji „powiązana faktura” / „nota do wielu faktur” – karta się nie pokazuje
  if (error) return { missing: true as const }
  const { error: tErr } = await supabase.from('invoice_relations').select('id', { head: true, count: 'exact' }).limit(1)
  if (tErr) return { missing: true as const }
  return { inv: data }
}

/** GET /api/ksef/inbox/[id]/related?q= – faktury, których dotyczy ten dokument, dokumenty powiązane z tą fakturą i lista do wyboru. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await getRequestUser()
  if (!user) return apiError(401, 'login')
  const { id } = await params
  const r = await load(id)
  if ('missing' in r) return NextResponse.json({ migrated: false })
  if (!r.inv) return apiError(404, 'invoice_not_found')
  if (!(await canAccessCompany(user, r.inv.company_id, { view: 'accounting' }))) return apiError(403, 'forbidden')
  const q = new URL(req.url).searchParams.get('q') ?? ''
  // Automatyczne powiązanie to zapis: tylko z prawem edycji (L6, przegląd 15.12)
  const canWrite = q
    ? false
    : !(await requireCompanyAccess(r.inv.company_id, { view: 'accounting', write: true })).error
  if (canWrite) await autoLinkRelated(r.inv).catch(e => console.error('[related] auto:', (e as Error).message))
  const view = await relatedView(r.inv, q)
  return NextResponse.json({ migrated: true, ...view }, { headers: { 'Cache-Control': 'no-store' } })
}

/** PUT /api/ksef/inbox/[id]/related { add?: uuid, remove?: uuid } – ręczne dodanie / „Odłącz” jednej faktury. */
export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await getRequestUser()
  if (!user) return apiError(401, 'login')
  const { id } = await params
  const r = await load(id)
  if ('missing' in r)
    return NextResponse.json({ error: 'Brak migracji „nota do wielu faktur” w bazie.' }, { status: 409 })
  if (!r.inv) return apiError(404, 'invoice_not_found')
  if (!(await canAccessCompany(user, r.inv.company_id, { permission: 'documents', write: true })))
    return apiError(403, 'forbidden')
  const body = (await req.json().catch(() => ({}))) as { add?: string | null; remove?: string | null }
  const supabase = createServiceRoleClient()
  const now = new Date().toISOString()
  if (body.add) {
    const target = String(body.add)
    if (target === id) return NextResponse.json({ error: 'Faktura nie może dotyczyć samej siebie.' }, { status: 400 })
    const { data: t } = await supabase
      .from('ksef_imported_invoices')
      .select('id, invoice_number')
      .eq('id', target)
      .eq('company_id', r.inv.company_id)
      .maybeSingle()
    if (!t) return NextResponse.json({ error: 'Nie znaleziono faktury do połączenia.' }, { status: 404 })
    const { data: back } = await supabase
      .from('invoice_relations')
      .select('id')
      .eq('invoice_id', target)
      .eq('related_invoice_id', id)
      .maybeSingle()
    if (back) return NextResponse.json({ error: 'Ta faktura jest już powiązana w drugą stronę.' }, { status: 400 })
    // Kwota i dni opóźnienia z pozycji dokumentu, jeśli wymieniają numer tej faktury
    const found = findReferencedAll(r.inv, [
      { id: String(t.id), invoice_number: (t.invoice_number as string | null) ?? null },
    ])[0]
    const { error } = await supabase.from('invoice_relations').upsert(
      {
        company_id: r.inv.company_id,
        invoice_id: id,
        related_invoice_id: target,
        amount: found?.amount ?? null,
        days_late: found?.days_late ?? null,
        description: found?.description ?? null,
        source: 'manual',
        created_by: user.id,
      },
      { onConflict: 'invoice_id,related_invoice_id' },
    )
    if (error) return NextResponse.json({ error: 'Nie udało się zapisać.' }, { status: 500 })
  } else if (body.remove) {
    const { error } = await supabase
      .from('invoice_relations')
      .delete()
      .eq('invoice_id', id)
      .eq('related_invoice_id', String(body.remove))
    if (error) return NextResponse.json({ error: 'Nie udało się zapisać.' }, { status: 500 })
  } else {
    return NextResponse.json({ error: 'Brak faktury.' }, { status: 400 })
  }
  // Ręczna zmiana: automat już nie dopisuje ani nie zmienia powiązań tego dokumentu
  await supabase.from('ksef_imported_invoices').update({ related_invoice_set_at: now, updated_at: now }).eq('id', id)
  return NextResponse.json({ ok: true })
}
