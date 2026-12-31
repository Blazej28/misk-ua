import { apiError } from '@/lib/http/api-errors'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { NextRequest, NextResponse } from 'next/server'
import { requireRowCompanyAccess } from '@/lib/auth/company-access'
import type { Permission } from '@/lib/team'
import { KsefImportedInvoice } from '@/lib/types'
import { safeErrorText } from '@/lib/security/safe-error'

/**
 * /api/ksef/invoices/[id] – szczegóły, notatki/status i usuwanie faktury z KSeF.
 *
 * Wcześniej trasa sprawdzała tylko członkostwo w firmie (każda rola, także Kadry i „Tylko podgląd”,
 * mogła zmienić dowolne pola faktury albo ją usunąć). Teraz:
 * - odczyt: podgląd księgowości (jak lista faktur),
 * - zmiana i usunięcie: uprawnienie „documents” dla zakupów (Subject2), „invoices” dla sprzedaży,
 * - zmienić można tylko notatki, tagi i status.
 */

/** Uprawnienie do zmiany faktury: zakupowa – dokumenty, sprzedażowa – faktury. */
async function writePermission(id: string): Promise<Permission | null> {
  const { data } = await createServiceRoleClient()
    .from('ksef_imported_invoices')
    .select('subject_type')
    .eq('id', id)
    .maybeSingle()
  if (!data) return null
  return data.subject_type === 'Subject2' ? 'documents' : 'invoices'
}

const EDITABLE = ['notes', 'tags', 'status'] as const

export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params
    const g = await requireRowCompanyAccess('ksef_imported_invoices', id, { view: 'accounting' })
    if (g.error) return g.error

    const { data: invoice, error } = await createServiceRoleClient()
      .from('ksef_imported_invoices')
      .select('*')
      .eq('id', id)
      .single()
    if (error || !invoice) return NextResponse.json({ error: 'Invoice not found' }, { status: 404 })

    return NextResponse.json(invoice as KsefImportedInvoice)
  } catch (error) {
    console.error('[ksef/invoices/id] GET error:', error)
    return NextResponse.json({ error: 'Failed to fetch invoice details' }, { status: 500 })
  }
}

export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params
    const permission = await writePermission(id)
    if (!permission) return NextResponse.json({ error: 'Invoice not found' }, { status: 404 })
    const g = await requireRowCompanyAccess('ksef_imported_invoices', id, { permission, write: true })
    if (g.error) return g.error

    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
    const patch: Record<string, unknown> = {}
    for (const k of EDITABLE) if (k in body) patch[k] = body[k]
    // Status tylko z listy (A-L8, przegląd 15.12)
    if ('status' in patch && !['imported', 'processed', 'exported'].includes(String(patch.status)))
      return NextResponse.json({ error: 'Nieprawidłowy status' }, { status: 400 })
    if (!Object.keys(patch).length) return apiError(400, 'no_changes')
    patch.updated_at = new Date().toISOString()

    const { data: updatedInvoice, error: updateError } = await createServiceRoleClient()
      .from('ksef_imported_invoices')
      .update(patch)
      .eq('id', id)
      .select()
      .single()
    if (updateError) return NextResponse.json({ error: safeErrorText(updateError?.message) }, { status: 400 })

    return NextResponse.json(updatedInvoice as KsefImportedInvoice)
  } catch (error) {
    console.error('[ksef/invoices/id] PUT error:', error)
    return NextResponse.json({ error: 'Failed to update invoice' }, { status: 500 })
  }
}

export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params
    const permission = await writePermission(id)
    if (!permission) return NextResponse.json({ error: 'Invoice not found' }, { status: 404 })
    const g = await requireRowCompanyAccess('ksef_imported_invoices', id, { permission, write: true })
    if (g.error) return g.error
    const supabase = createServiceRoleClient()

    // Faktura / paragon ze zdjęcia: usunięcie z Zakupów = to nie jest koszt firmy. Zdjęcie zostaje
    // w „Moje dokumenty” jako „inny dokument” (nie liczy się w kosztach i nie odczyta się ponownie).
    const { data: photo } = await supabase
      .from('ksef_imported_invoices')
      .select('document_id, origin')
      .eq('id', id)
      .maybeSingle()
    if (photo?.origin === 'photo' && photo.document_id) {
      await supabase
        .from('documents')
        .update({ document_type: 'other', purchase_ai_error: 'Usunięto z Zakupów' })
        .eq('id', photo.document_id)
    }

    const { error } = await supabase.from('ksef_imported_invoices').delete().eq('id', id).eq('company_id', g.companyId!)
    if (error) return NextResponse.json({ error: safeErrorText(error?.message) }, { status: 400 })

    return NextResponse.json({ success: true })
  } catch (error) {
    console.error('[ksef/invoices/id] DELETE error:', error)
    return NextResponse.json({ error: 'Failed to delete invoice' }, { status: 500 })
  }
}
