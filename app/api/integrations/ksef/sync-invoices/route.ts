import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { createKsefClient, type KsefConfig } from '@/lib/ksef/ksef-client'
import { createServerClient } from '@/lib/supabase/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'

interface SyncInvoicesRequest {
  company_id: string
  date_from: string // ISO date
  date_to: string   // ISO date
  direction: 'incoming' | 'outgoing' | 'both'
}

interface SyncInvoicesResponse {
  success: boolean
  downloaded_count?: number
  created_count?: number
  duplicate_count?: number
  errors?: string[]
  error_code?: string
  message?: string
}

export async function POST(request: NextRequest): Promise<NextResponse<SyncInvoicesResponse>> {
  const __b = await request.clone().json().catch(() => ({}))
  const __g = await requireCompanyAccess(__b?.company_id, { permission: 'ksef' })
  if (__g.error) return __g.error as never
  const adminSupabase = createServiceRoleClient()
  
  try {
    // 1. Parse & validate request body
    const body: SyncInvoicesRequest = await request.json()
    const { company_id, date_from, date_to, direction } = body

    if (!company_id || !date_from || !date_to || !direction) {
      return NextResponse.json(
        {
          success: false,
          downloaded_count: 0,
          created_count: 0,
          duplicate_count: 0,
          message: 'Brakują wymagane parametry',
          errors: ['company_id, date_from, date_to, direction are required']
        },
        { status: 400 }
      )
    }

    // 2. Get company data
    const { data: company, error: companyError } = await adminSupabase
      .from('companies')
      .select('*')
      .eq('id', company_id)
      .single()

    if (companyError || !company) {
      return NextResponse.json(
        {
          success: false,
          downloaded_count: 0,
          created_count: 0,
          duplicate_count: 0,
          message: 'Nie znaleziono firmy',
          errors: ['Company not found']
        },
        { status: 404 }
      )
    }

    // 3. Get KSeF integration config
    const { data: integration, error: integrationError } = await adminSupabase
      .from('ksef_integrations')
      .select('id, company_id, nip, environment, auth_method, connection_status, certificate_status, certificate_ref, token_ref, can_receive_invoices, can_send_invoices')
      .eq('company_id', company_id)
      .single()

    if (integrationError || !integration) {
      return NextResponse.json(
        {
          success: false,
          downloaded_count: 0,
          created_count: 0,
          duplicate_count: 0,
          error_code: 'KSEF_NOT_CONFIGURED',
          message: 'Integracja KSeF nie jest skonfigurowana dla tej firmy',
          errors: ['KSeF integration not configured']
        },
        { status: 400 }
      )
    }

    // 4. Check connection_status
    if (integration.connection_status !== 'connected') {
      return NextResponse.json(
        {
          success: false,
          downloaded_count: 0,
          created_count: 0,
          duplicate_count: 0,
          error_code: 'KSEF_PERMISSION_NOT_GRANTED',
          message: `Brak aktywnego połączenia KSeF. Status: ${integration.connection_status}. Kliknij "Sprawdź połączenie" na stronie Integracja KSeF.`,
          errors: ['Connection not active']
        },
        { status: 403 }
      )
    }

    // 5. Check certificate_status
    if (integration.certificate_status !== 'aktywny') {
      return NextResponse.json(
        {
          success: false,
          downloaded_count: 0,
          created_count: 0,
          duplicate_count: 0,
          error_code: 'KSEF_CERTIFICATE_NOT_ACTIVE',
          message: `Certyfikat nie jest aktywny. Status: ${integration.certificate_status}`,
          errors: ['Certificate not active']
        },
        { status: 400 }
      )
    }

    // 6. Check if KSeF API is connected (look for credentials in encrypted fields)
    if (!integration.certificate_ref && !integration.token_ref) {
      return NextResponse.json(
        {
          success: false,
          downloaded_count: 0,
          created_count: 0,
          duplicate_count: 0,
          error_code: 'KSEF_API_NOT_CONNECTED',
          message: 'Klient API KSeF 2.0 nie jest jeszcze podłączony',
          errors: ['KSeF API credentials not available']
        },
        { status: 503 }
      )
    }

    // 7. Create KSeF client
    const ksefConfig: KsefConfig = {
      companyId: company_id,
      nip: company.nip || '',
      environment: integration.environment || 'test',
      authMethod: integration.auth_method || 'certificate',
      certificateRef: integration.certificate_ref,
      tokenRef: integration.token_ref,
      canReceiveInvoices: integration.can_receive_invoices ?? true,
      canSendInvoices: integration.can_send_invoices ?? false,
    }

    let ksefClient
    try {
      ksefClient = createKsefClient(ksefConfig)
    } catch (error) {
      return NextResponse.json(
        {
          success: false,
          downloaded_count: 0,
          created_count: 0,
          duplicate_count: 0,
          error_code: 'KSEF_API_NOT_CONNECTED',
          message: 'Klient API KSeF 2.0 nie jest jeszcze podłączony',
          errors: ['KSeF client initialization failed']
        },
        { status: 503 }
      )
    }

    // 8. Test connection first
    const connectionTest = await ksefClient.testConnection()
    if (!connectionTest.success) {
      return NextResponse.json(
        {
          success: false,
          downloaded_count: 0,
          created_count: 0,
          duplicate_count: 0,
          error_code: connectionTest.errorCode,
          message: `Błąd połączenia z KSeF: ${connectionTest.errorMessage}`,
          errors: [connectionTest.errorMessage || 'Connection failed']
        },
        { status: 503 }
      )
    }

    // 9. Sync invoices based on direction
    let allInvoices = []
    let syncErrors = []

    if (direction === 'incoming' || direction === 'both') {
      const incomingResult = await ksefClient.fetchIncomingInvoices(date_from, date_to)
      if (!incomingResult.success) {
        syncErrors.push(`Incoming: ${incomingResult.error?.message || 'Unknown error'}`)
      } else {
        allInvoices = [...allInvoices, ...incomingResult.invoices]
      }
    }

    if (direction === 'outgoing' || direction === 'both') {
      // TODO: Implement outgoing invoices fetch when KSeF client supports it
      // For now, skip outgoing
    }

    // 10. Process downloaded invoices and save to documents table
    let createdCount = 0
    let duplicateCount = 0
    const processingErrors = []

    for (const invoice of allInvoices) {
      try {
        // Check if document with this ksef_number already exists
        const { data: existing } = await adminSupabase
          .from('documents')
          .select('id')
          .eq('company_id', company_id)
          .eq('ksef_number', invoice.ksefNumber)
          .single()

        if (existing) {
          duplicateCount++
          continue
        }

        // Create document record
        const { error: insertError } = await adminSupabase
          .from('documents')
          .insert({
            company_id,
            source: 'ksef',
            document_type: 'invoice',
            status: 'received',
            ksef_number: invoice.ksefNumber,
            invoice_number: invoice.invoiceNumber,
            issue_date: invoice.issueDate,
            seller_nip: invoice.issuerNip,
            buyer_nip: invoice.recipientNip,
            gross_amount: invoice.grossAmount,
            net_amount: invoice.netAmount,
            vat_amount: invoice.vatAmount,
            currency: invoice.currency,
            invoice_type: invoice.invoiceType,
            xml_url: '', // TODO: Get from KSeF response if available
            raw_payload: invoice.rawPayload,
            created_at: new Date().toISOString(),
          })

        if (insertError) {
          processingErrors.push(`${invoice.ksefNumber}: ${insertError.message}`)
        } else {
          createdCount++
        }
      } catch (error) {
        processingErrors.push(
          `${invoice.ksefNumber}: ${error instanceof Error ? error.message : 'Unknown error'}`
        )
      }
    }

    // 11. Save sync history
    try {
      await adminSupabase
        .from('ksef_sync_history')
        .insert({
          company_id,
          direction,
          date_from,
          date_to,
          downloaded_count: allInvoices.length,
          created_count: createdCount,
          duplicate_count: duplicateCount,
          errors: processingErrors.length > 0 ? processingErrors : null,
          synced_at: new Date().toISOString(),
        })
    } catch (error) {
      console.error('[ksef/sync-invoices] Failed to save history:', error)
    }

    // 12. Update last_sync_at in ksef_integrations table
    try {
      await adminSupabase
        .from('ksef_integrations')
        .update({ last_sync_at: new Date().toISOString() })
        .eq('company_id', company_id)
    } catch (error) {
      console.error('[ksef/sync-invoices] Failed to update last_sync_at:', error)
    }

    // 13. Return response
    return NextResponse.json({
      success: true,
      downloaded_count: allInvoices.length,
      created_count: createdCount,
      duplicate_count: duplicateCount,
      errors: [...syncErrors, ...processingErrors],
    })

  } catch (error) {
    console.error('[ksef/sync-invoices] Unexpected error:', error)
    return NextResponse.json(
      {
        success: false,
        downloaded_count: 0,
        created_count: 0,
        duplicate_count: 0,
        message: 'Wewnętrzny błąd serwera',
        errors: ['Internal server error']
      },
      { status: 500 }
    )
  }
}
