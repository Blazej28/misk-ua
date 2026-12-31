import { rowsIn } from '@/lib/supabase/fetch-all'
import { apiError } from '@/lib/http/api-errors'
import { canAccessCompany } from '@/lib/auth/company-access'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { claimPhotoInvoices } from '@/lib/documents/photo-purchase'
import { getRequestUser } from '@/lib/session'
import { NextRequest, NextResponse, after } from 'next/server'
import { startXmlFetch } from '@/lib/ksef/xml-runs'
import { startPendingPurchaseApprovalsQuietly } from '@/lib/approvals/server'
import { createClient } from '@/lib/supabase/server'
import { KsefInvoiceImportRequest, KsefInvoiceImportResponse, KsefImportedInvoice } from '@/lib/types'
import { todayInCountry } from '@/lib/today'

/**
 * POST /api/ksef/invoices/import
 *
 * Import selected invoices from KSeF into the database.
 * Saves invoice metadata to ksef_imported_invoices table.
 *
 * Request body:
 * {
 *   selectedInvoices: Array<{
 *     ksefNumber: string
 *     subjectType: 'Subject1' | 'Subject2'
 *   }>
 * }
 */
export async function POST(request: NextRequest) {
  try {
    const supabase = createServiceRoleClient()

    // Get user session
    const user = await getRequestUser(supabase)
    if (!user) {
      return apiError(401, 'login')
    }

    const body: KsefInvoiceImportRequest = await request.json()
    const { selectedInvoices, companyId: requestCompanyId } = body

    if (!Array.isArray(selectedInvoices) || selectedInvoices.length === 0) {
      return NextResponse.json({ error: 'No invoices selected for import' }, { status: 400 })
    }

    // Get user's company
    let companyId = requestCompanyId

    if (!companyId) {
      const { data: companyUsers, error: companyError } = await supabase
        .from('company_users')
        .select('company_id')
        .eq('user_id', user.id)

      if (companyError || !companyUsers || companyUsers.length === 0) {
        return NextResponse.json({ error: 'No company found for user' }, { status: 403 })
      }

      // Use first company
      companyId = companyUsers[0].company_id
    }

    if (!companyId || !(await canAccessCompany(user, companyId, { permission: 'ksef', write: true }))) {
      return apiError(403, 'company_forbidden')
    }

    let created = 0
    let skipped = 0
    let failed = 0
    const errors: Array<{ ksefNumber: string; message: string }> = []

    // Dane przychodzą z przeglądarki: przyjmujemy tylko numer KSeF we właściwym formacie, którego NIP (pierwsze
    // 10 cyfr = sprzedawca) zgadza się z fakturą, a firma jest sprzedawcą albo nabywcą (A-M7, przegląd 15.12).
    // Treść faktury i tak pobiera się potem z KSeF (startXmlFetch) i nadpisuje te dane.
    const { data: own } = await supabase.from('companies').select('nip').eq('id', companyId).maybeSingle()
    const digits = (v: unknown) => String(v ?? '').replace(/\D/g, '')
    const ownNip = digits((own as { nip?: string | null } | null)?.nip) || '-'
    const KSEF_NO = /^\d{10}-\d{8}-[0-9A-F]{12}-[0-9A-F]{2}$/i
    const valid = selectedInvoices.filter(p => {
      const no = String(p.ksefNumber ?? '').trim()
      const seller = digits(p.sellerNip)
      const ok =
        KSEF_NO.test(no) &&
        no.slice(0, 10) === seller &&
        (p.subjectType === 'Subject1'
          ? seller === ownNip
          : p.subjectType === 'Subject2'
            ? digits(p.buyerNip) === ownNip
            : true) // Podmiot 3 (np. odbiorca/płatnik) – sam format i NIP sprzedawcy w numerze
      if (!ok) {
        failed++
        errors.push({ ksefNumber: no.slice(0, 40), message: 'Nieprawidłowy numer KSeF albo faktura innej firmy' })
      }
      return ok
    })

    // Hurtowo: sprawdzamy, co już jest, i wstawiamy paczkami (szybko także dla setek faktur)
    for (let i = 0; i < valid.length; i += 500) {
      const part = valid.slice(i, i + 500)
      const { data: existing, error: existingError } = await rowsIn(
        part.map(p => p.ksefNumber),
        numbers =>
          supabase
            .from('ksef_imported_invoices')
            .select('ksef_number')
            .eq('company_id', companyId)
            .in('ksef_number', numbers),
      )
      if (existingError) throw new Error(existingError.message)
      const have = new Set((existing ?? []).map((e: { ksef_number: string }) => e.ksef_number))
      const fresh = part.filter(p => p.ksefNumber && !have.has(p.ksefNumber))
      skipped += part.length - fresh.length
      if (fresh.length === 0) continue

      const rows = fresh.map(selectedInvoice => ({
        company_id: companyId,
        ksef_number: selectedInvoice.ksefNumber,
        invoice_number: selectedInvoice.invoiceNumber ?? selectedInvoice.ksefNumber,
        seller_nip: selectedInvoice.sellerNip ?? null,
        seller_name: selectedInvoice.sellerName ?? null,
        buyer_nip: selectedInvoice.buyerNip ?? null,
        buyer_name: selectedInvoice.buyerName ?? null,
        net_amount: selectedInvoice.netAmount ?? 0,
        vat_amount: selectedInvoice.vatAmount ?? 0,
        gross_amount: selectedInvoice.grossAmount ?? 0,
        currency: selectedInvoice.currency ?? 'PLN',
        subject_type: selectedInvoice.subjectType,
        status: 'imported',
        issue_date: selectedInvoice.issueDate ?? todayInCountry(),
        invoicing_date: selectedInvoice.invoicingDate ?? null,
      }))

      // Faktura dodana wcześniej zdjęciem: dostaje numer i dane z KSeF zamiast drugiego wiersza (opis zostaje)
      const toInsert = await claimPhotoInvoices(companyId, rows)
      created += rows.length - toInsert.length
      if (!toInsert.length) continue
      const { error: insertError } = await supabase.from('ksef_imported_invoices').insert(toInsert)
      if (insertError) {
        failed += toInsert.length
        errors.push({ ksefNumber: toInsert[0].ksef_number, message: insertError.message })
      } else {
        created += toInsert.length
      }
    }

    // Pełna treść (pozycje) zaimportowanych faktur: pobieranie paczkowe w tle
    if (created > 0) after(() => startXmlFetch('import').then(() => undefined))
    if (created > 0 && companyId) {
      const cid = companyId
      after(() => startPendingPurchaseApprovalsQuietly(cid))
    }

    const response: KsefInvoiceImportResponse = {
      success: failed === 0,
      created,
      skipped,
      failed,
      ...(errors.length > 0 && { errors }),
    }

    return NextResponse.json(response)
  } catch (error) {
    console.error('KSeF import error:', error)
    return NextResponse.json({ error: 'Failed to import invoices from KSeF' }, { status: 500 })
  }
}
