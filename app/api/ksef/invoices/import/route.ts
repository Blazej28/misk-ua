import { createServiceRoleClient } from '@/lib/supabase/server'
import { getRequestUser, hasCompanyAccess } from '@/lib/session'
import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { KsefInvoiceImportRequest, KsefInvoiceImportResponse, KsefImportedInvoice } from '@/lib/types'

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
      return NextResponse.json(
        { error: 'Unauthorized' },
        { status: 401 }
      )
    }

    const body: KsefInvoiceImportRequest = await request.json()
    const { selectedInvoices, companyId: requestCompanyId } = body

    if (!Array.isArray(selectedInvoices) || selectedInvoices.length === 0) {
      return NextResponse.json(
        { error: 'No invoices selected for import' },
        { status: 400 }
      )
    }

    // Get user's company
    let companyId = requestCompanyId
    
    if (!companyId) {
      const { data: companyUsers, error: companyError } = await supabase
        .from('company_users')
        .select('company_id')
        .eq('user_id', user.id)

      if (companyError || !companyUsers || companyUsers.length === 0) {
        return NextResponse.json(
          { error: 'No company found for user' },
          { status: 403 }
        )
      }

      // Use first company
      companyId = companyUsers[0].company_id
    }

    if (!companyId || !(await hasCompanyAccess(user.id, companyId, user.role))) {
      return NextResponse.json({ error: 'Brak dostępu do firmy' }, { status: 403 })
    }

    let created = 0
    let skipped = 0
    let failed = 0
    const errors: Array<{ ksefNumber: string; message: string }> = []

    // Process each selected invoice
    for (const selectedInvoice of selectedInvoices) {
      try {
        // Check if invoice already exists
        const { data: existingInvoice } = await supabase
          .from('ksef_imported_invoices')
          .select('id')
          .eq('company_id', companyId)
          .eq('ksef_number', selectedInvoice.ksefNumber)
          .single()

        if (existingInvoice) {
          skipped++
          continue
        }

        // Create invoice record from request data
        const newInvoice = {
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
          issue_date: selectedInvoice.issueDate ?? new Date().toISOString().split('T')[0],
          invoicing_date: selectedInvoice.invoicingDate ?? null,
        }

        const { error: insertError } = await supabase
          .from('ksef_imported_invoices')
          .insert([newInvoice])

        if (insertError) {
          failed++
          errors.push({
            ksefNumber: selectedInvoice.ksefNumber,
            message: insertError.message,
          })
        } else {
          created++
        }
      } catch (error) {
        failed++
        errors.push({
          ksefNumber: selectedInvoice.ksefNumber,
          message: error instanceof Error ? error.message : 'Unknown error',
        })
      }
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
    console.error('[v0] KSeF import error:', error)
    return NextResponse.json(
      { error: 'Failed to import invoices from KSeF' },
      { status: 500 }
    )
  }
}
