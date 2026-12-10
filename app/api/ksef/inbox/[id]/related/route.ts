import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { getRequestUser, hasCompanyAccess } from '@/lib/session'
import { autoLinkRelated, relatedView } from '@/lib/ksef/related-invoice'

export const dynamic = 'force-dynamic'

const COLS = 'id, company_id, subject_type, seller_nip, seller_name, invoice_number, issue_date, notes, ai_description, xml_content, related_invoice_id, related_invoice_set_at'

async function load(id: string) {
  const { data, error } = await createServiceRoleClient().from('ksef_imported_invoices').select(COLS).eq('id', id).maybeSingle()
  // Baza bez migracji „powiązana faktura” – karta się nie pokazuje
  if (error) return { missing: true as const }
  return { inv: data }
}

/** GET /api/ksef/inbox/[id]/related?q= – faktura, której dotyczy ta faktura/nota, dokumenty powiązane z nią i lista do wyboru. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await getRequestUser()
  if (!user) return NextResponse.json({ error: 'Zaloguj się ponownie' }, { status: 401 })
  const { id } = await params
  const r = await load(id)
  if ('missing' in r) return NextResponse.json({ migrated: false })
  if (!r.inv) return NextResponse.json({ error: 'Nie znaleziono faktury' }, { status: 404 })
  if (!(await hasCompanyAccess(user.id, r.inv.company_id, user.role, undefined, 'accounting'))) return NextResponse.json({ error: 'Brak dostępu' }, { status: 403 })
  let inv = r.inv
  const q = new URL(req.url).searchParams.get('q') ?? ''
  if (!q && (await autoLinkRelated(inv).catch(() => false))) {
    const again = await load(id)
    if (!('missing' in again) && again.inv) inv = again.inv
  }
  const view = await relatedView(inv, q)
  return NextResponse.json({ migrated: true, ...view }, { headers: { 'Cache-Control': 'no-store' } })
}

/** PUT /api/ksef/inbox/[id]/related { related_invoice_id: uuid | null } – ręczne połączenie albo „Odłącz”. */
export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await getRequestUser()
  if (!user) return NextResponse.json({ error: 'Zaloguj się ponownie' }, { status: 401 })
  const { id } = await params
  const r = await load(id)
  if ('missing' in r) return NextResponse.json({ error: 'Brak migracji „powiązana faktura” w bazie.' }, { status: 409 })
  if (!r.inv) return NextResponse.json({ error: 'Nie znaleziono faktury' }, { status: 404 })
  if (!(await hasCompanyAccess(user.id, r.inv.company_id, user.role, 'documents'))) return NextResponse.json({ error: 'Brak dostępu' }, { status: 403 })
  const body = (await req.json().catch(() => ({}))) as { related_invoice_id?: string | null }
  const target = body.related_invoice_id ? String(body.related_invoice_id) : null
  const supabase = createServiceRoleClient()
  if (target) {
    if (target === id) return NextResponse.json({ error: 'Faktura nie może dotyczyć samej siebie.' }, { status: 400 })
    const { data: t } = await supabase.from('ksef_imported_invoices').select('id, related_invoice_id').eq('id', target).eq('company_id', r.inv.company_id).maybeSingle()
    if (!t) return NextResponse.json({ error: 'Nie znaleziono faktury do połączenia.' }, { status: 404 })
    if (t.related_invoice_id === id) return NextResponse.json({ error: 'Ta faktura jest już powiązana w drugą stronę.' }, { status: 400 })
  }
  const { error } = await supabase
    .from('ksef_imported_invoices')
    .update({ related_invoice_id: target, related_invoice_set_at: new Date().toISOString(), updated_at: new Date().toISOString() })
    .eq('id', id)
  if (error) return NextResponse.json({ error: 'Nie udało się zapisać.' }, { status: 500 })
  return NextResponse.json({ ok: true })
}
