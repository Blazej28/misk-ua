import { apiError } from '@/lib/http/api-errors'
import { canAccessCompany } from '@/lib/auth/company-access'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { KSEF_SUBJECT_LABEL, type KsefSubject } from '@/lib/ksef/subjects'
import { getRequestUser } from '@/lib/session'
import { logDataExport } from '@/lib/access-history'
import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { safeErrorText } from '@/lib/security/safe-error'
import { noFormula } from '@/lib/security/csv-safe'
import { allRows } from '@/lib/supabase/fetch-all'
import { todayInCountry } from '@/lib/today'

/**
 * POST /api/ksef/invoices/export
 *
 * Export invoices to CSV format
 *
 * Request body:
 * {
 *   invoiceIds?: string[] (if provided, only export these)
 *   filters?: {
 *     subjectType?: 'Subject1' | 'Subject2'
 *     status?: string
 *     dateFrom?: string
 *     dateTo?: string
 *   }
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

    const body = await request.json()
    const { invoiceIds, filters = {}, companyId: requestCompanyId } = body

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

    if (!companyId || !(await canAccessCompany(user, companyId, { permission: 'ksef', write: false }))) {
      return apiError(403, 'company_forbidden')
    }

    // Build query
    let query = supabase.from('ksef_imported_invoices').select('*').eq('company_id', companyId)

    // Apply filters
    if (invoiceIds && invoiceIds.length > 0) {
      query = query.in('id', invoiceIds)
    }

    if (filters.subjectType) {
      query = query.eq('subject_type', filters.subjectType)
    }

    if (filters.status) {
      query = query.eq('status', filters.status)
    }

    if (filters.dateFrom) {
      query = query.gte('issue_date', filters.dateFrom)
    }

    if (filters.dateTo) {
      query = query.lte('issue_date', filters.dateTo)
    }

    const { data: invoices, error } = await allRows(query)

    if (error) {
      return NextResponse.json({ error: safeErrorText(error?.message) }, { status: 400 })
    }

    if (!invoices || invoices.length === 0) {
      return NextResponse.json({ error: 'No invoices to export' }, { status: 400 })
    }

    // Generate CSV
    const headers = [
      'Invoice Number',
      'KSeF Number',
      'Issue Date',
      'Seller NIP',
      'Seller Name',
      'Buyer Identifier',
      'Buyer Name',
      'Net Amount',
      'VAT Amount',
      'Gross Amount',
      'Currency',
      'Invoice Type',
      'Subject Type',
      'Status',
      'Notes',
      'Imported At',
    ]

    const rows = invoices.map(invoice => [
      invoice.invoice_number || '',
      invoice.ksef_number || '',
      invoice.issue_date || '',
      invoice.seller_nip || '',
      invoice.seller_name || '',
      invoice.buyer_identifier_value || '',
      invoice.buyer_name || '',
      invoice.net_amount || 0,
      invoice.vat_amount || 0,
      invoice.gross_amount || 0,
      invoice.currency || 'PLN',
      invoice.invoice_type || '',
      KSEF_SUBJECT_LABEL[invoice.subject_type as KsefSubject] ?? 'Zakupy',
      invoice.status || '',
      invoice.notes || '',
      invoice.imported_at || '',
    ])

    // Create CSV content
    const csvContent = [
      headers.join(','),
      ...rows.map(row =>
        row
          .map(cell => `"${(typeof cell === 'number' ? String(cell) : noFormula(String(cell))).replace(/"/g, '""')}"`)
          .join(','),
      ),
    ].join('\n')

    // Return as CSV file
    const filename = `faktury-${todayInCountry()}.csv`

    await logDataExport(companyId, { id: user.id }, 'Faktury z KSeF (CSV)', invoices.length)
    return new NextResponse(csvContent, {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${filename}"`,
      },
    })
  } catch (error) {
    console.error('CSV export error:', error)
    return NextResponse.json({ error: 'Failed to export invoices to CSV' }, { status: 500 })
  }
}
