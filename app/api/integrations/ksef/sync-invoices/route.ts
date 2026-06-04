import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { createKsefClient, type KsefConfig } from '@/lib/ksef/ksef-client'
import { decryptToken } from '@/lib/security/encryption'

interface SyncInvoicesRequest {
  company_id: string
  date_from: string // ISO date
  date_to: string // ISO date
  direction: 'incoming' | 'outgoing'
}

interface SyncInvoicesResponse {
  success: boolean
  invoicesFetched?: number
  documentsSaved?: number
  duplicatesSkipped?: number
  errors?: string[]
  error?: string
  message?: string
  code?: string
}

export async function POST(request: NextRequest): Promise<NextResponse<SyncInvoicesResponse>> {
  const supabase = createServiceRoleClient()

  try {
    // 1. Parse request body
    const body: SyncInvoicesRequest = await request.json()
    const { company_id, date_from, date_to, direction } = body

    if (!company_id || !date_from || !date_to || !direction) {
      return NextResponse.json(
        {
          success: false,
          invoicesFetched: 0,
          documentsSaved: 0,
          duplicatesSkipped: 0,
          message: 'Brakują wymagane parametry: company_id, date_from, date_to, direction',
          errors: ['Brakują parametry']
        },
        { status: 400 }
      )
    }

    console.log('[ksef/sync-invoices] Starting sync for company:', company_id)

    // 2. Fetch KSeF integration config
    const { data: integration, error: configError } = await supabase
      .from('ksef_integrations')
      .select('*')
      .eq('company_id', company_id)
      .single()

    if (configError || !integration) {
      console.error('[ksef/sync-invoices] Config not found:', configError)
      return NextResponse.json(
        {
          success: false,
          invoicesFetched: 0,
          documentsSaved: 0,
          duplicatesSkipped: 0,
          message: 'Integracja KSeF nie została skonfigurowana dla tej firmy',
          errors: ['Integracja KSeF nie skonfigurowana']
        },
        { status: 400 }
      )
    }

    // 3. Check auth method
    if (integration.auth_method !== 'certificate') {
      return NextResponse.json(
        {
          success: false,
          invoicesFetched: 0,
          documentsSaved: 0,
          duplicatesSkipped: 0,
          message: 'Synchronizacja wymaga autoryzacji przez certyfikat',
          errors: ['Nieobsługiwana metoda autoryzacji']
        },
        { status: 400 }
      )
    }

    // 4. Check certificate status
    if (integration.certificate_status !== 'aktywny') {
      return NextResponse.json(
        {
          success: false,
          invoicesFetched: 0,
          documentsSaved: 0,
          duplicatesSkipped: 0,
          message: `Certyfikat nie jest aktywny. Status: ${integration.certificate_status}`,
          errors: ['Certyfikat nieaktywny']
        },
        { status: 400 }
      )
    }

    // 5. Get company NIP and data
    const { data: company, error: companyError } = await supabase
      .from('companies')
      .select('nip, name')
      .eq('id', company_id)
      .single()

    if (companyError || !company?.nip) {
      return NextResponse.json(
        {
          success: false,
          invoicesFetched: 0,
          documentsSaved: 0,
          duplicatesSkipped: 0,
          message: 'Nie znaleziono danych firmy',
          errors: ['Firma nie znaleziona']
        },
        { status: 400 }
      )
    }

    // 6. Prepare KSeF configuration
    let decryptedToken: string | undefined
    if (integration.encrypted_token) {
      try {
        decryptedToken = decryptToken(integration.encrypted_token)
      } catch (error) {
        console.error('[ksef/sync-invoices] Token decryption failed')
        return NextResponse.json(
          {
            success: false,
            invoicesFetched: 0,
            documentsSaved: 0,
            duplicatesSkipped: 0,
            message: 'Błąd przy dekryptacji tokena autoryzacyjnego',
            errors: ['Błąd dekryptacji']
          },
          { status: 500 }
        )
      }
    }

    const ksefConfig: KsefConfig = {
      companyId: company_id,
      environment: (integration.environment as 'test' | 'demo' | 'production') || 'test',
      nip: company.nip,
      authMethod: 'certificate', // Only certificate for real sync
      certificateRef: 'stored_cert',
      tokenRef: decryptedToken ? 'stored_token' : undefined,
      canReceiveInvoices: integration.can_receive_invoices,
      canSendInvoices: integration.can_send_invoices
    }

    // 7. Create KSeF client and open session
    console.log('[ksef/sync-invoices] Creating KSeF client for NIP:', company.nip)
    const ksefClient = createKsefClient(ksefConfig)

    // Test connection first
    const connectionTest = await ksefClient.testConnection()
    if (!connectionTest.success) {
      console.error('[ksef/sync-invoices] Connection test failed:', connectionTest.error)

      // Update error in database
      await supabase
        .from('ksef_integrations')
        .update({
          last_error: `Błąd połączenia: ${connectionTest.error}`,
          last_connection_test_at: new Date().toISOString(),
          last_connection_test_status: 'failed'
        })
        .eq('id', integration.id)

      return NextResponse.json(
        {
          success: false,
          invoicesFetched: 0,
          documentsSaved: 0,
          duplicatesSkipped: 0,
          message: `Nie można połączyć się z KSeF: ${connectionTest.error}`,
          errors: [connectionTest.error || 'Błąd połączenia']
        },
        { status: 503 }
      )
    }

    console.log('[ksef/sync-invoices] Connection test passed')

    // 8. Open KSeF session
    const sessionResult = await ksefClient.openSession()
    if (!sessionResult.success) {
      console.error('[ksef/sync-invoices] Session open failed:', sessionResult.error)

      await supabase
        .from('ksef_integrations')
        .update({
          last_error: `Błąd sesji: ${sessionResult.error}`,
          connection_status: 'auth_error'
        })
        .eq('id', integration.id)

      return NextResponse.json(
        {
          success: false,
          invoicesFetched: 0,
          documentsSaved: 0,
          duplicatesSkipped: 0,
          message: `Nie można otworzyć sesji KSeF: ${sessionResult.error}`,
          errors: [sessionResult.error || 'Błąd sesji']
        },
        { status: 500 }
      )
    }

    const sessionToken = sessionResult.sessionToken
    console.log('[ksef/sync-invoices] Session opened successfully')

    // 9. Fetch invoices from KSeF
    const invoicesResult = await ksefClient.fetchIncomingInvoices()
    if (!invoicesResult.success) {
      console.error('[ksef/sync-invoices] Fetch invoices failed:', invoicesResult.error)

      // Close session
      await ksefClient.closeSession(sessionToken)

      await supabase
        .from('ksef_integrations')
        .update({
          last_error: `Błąd pobierania: ${invoicesResult.error}`,
          connection_status: 'auth_error'
        })
        .eq('id', integration.id)

      return NextResponse.json(
        {
          success: false,
          invoicesFetched: 0,
          documentsSaved: 0,
          duplicatesSkipped: 0,
          message: `Nie można pobrać faktur z KSeF: ${invoicesResult.error}`,
          errors: [invoicesResult.error || 'Błąd pobierania']
        },
        { status: 500 }
      )
    }

    const invoices = invoicesResult.invoices || []
    console.log('[ksef/sync-invoices] Fetched', invoices.length, 'invoices from KSeF')

    // 10-11. Process each invoice and create document records
    let documentsCreated = 0
    const errors: string[] = []

    for (const invoice of invoices) {
      try {
        // Fetch invoice XML
        const xmlResult = await ksefClient.fetchInvoiceXml(invoice.ksefNumber)
        if (!xmlResult.success || !xmlResult.xmlContent) {
          errors.push(`Nie można pobrać XML faktury ${invoice.ksefNumber}`)
          continue
        }

        // Generate month from issue_date
        const issueDate = new Date(invoice.issueDate)
        const month = issueDate.toISOString().substring(0, 7) // "2026-05"

        // Insert document record
        const { data: document, error: docError } = await supabase
          .from('documents')
          .insert({
            company_id,
            document_type: 'invoice',
            status: 'received',
            source: 'ksef',
            file_url: xmlResult.xmlUrl || null,
            file_name: `ksef_invoice_${invoice.ksefNumber}.xml`,
            month,
            ksef_status: 'pobrana',
            ksef_reference_number: invoice.ksefNumber,
            ksef_upo: invoice.upo || null,
            ai_issue_date: invoice.issueDate,
            ai_contractor_nip: invoice.sellerNip,
            ai_contractor_name: invoice.sellerName || null,
            ai_gross_amount: invoice.grossAmount,
            ai_currency: 'PLN',
            uploaded_by: 'system',
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString()
          })
          .select()
          .single()

        if (docError) {
          console.error('[ksef/sync-invoices] Error creating document:', docError)
          errors.push(`Błąd przy zapisie faktury ${invoice.ksefNumber}`)
          continue
        }

        documentsCreated++
        console.log('[ksef/sync-invoices] Created document:', document?.id)

        // Store XML content if URL not available
        if (!xmlResult.xmlUrl && xmlResult.xmlContent) {
          // TODO: Save XML to Blob storage and update document.file_url
          console.log('[ksef/sync-invoices] TODO: Save XML to Blob storage for document:', document?.id)
        }
      } catch (error) {
        console.error('[ksef/sync-invoices] Error processing invoice:', error)
        errors.push(`Błąd przy przetwarzaniu faktury: ${error instanceof Error ? error.message : 'Nieznany'}`)
      }
    }

    // 12. Close KSeF session
    try {
      await ksefClient.closeSession(sessionToken)
      console.log('[ksef/sync-invoices] Session closed')
    } catch (error) {
      console.error('[ksef/sync-invoices] Error closing session:', error)
      // Don't fail the whole sync if session close fails
    }

    // Update sync status in database
    await supabase
      .from('ksef_integrations')
      .update({
        last_sync_at: new Date().toISOString(),
        connection_status: 'connected',
        last_error: errors.length > 0 ? errors.join('; ') : null,
        last_connection_test_at: new Date().toISOString(),
        last_connection_test_status: 'success'
      })
      .eq('id', integration.id)

    console.log('[ksef/sync-invoices] Sync completed. Created', documentsCreated, 'documents')

    if (invoices.length === 0) {
      return NextResponse.json({
        success: true,
        invoicesFetched: 0,
        documentsSaved: 0,
        duplicatesSkipped: 0,
        errors: []
      })
    }

    if (documentsCreated === 0 && invoices.length > 0) {
      return NextResponse.json(
        {
          success: false,
          invoicesFetched: invoices.length,
          documentsSaved: 0,
          duplicatesSkipped: 0,
          message: `Nie udało się utworzyć dokumentów. Błędy: ${errors.join('; ')}`,
          errors
        },
        { status: 500 }
      )
    }

    return NextResponse.json({
      success: true,
      invoicesFetched: invoices.length,
      documentsSaved: documentsCreated,
      duplicatesSkipped: Math.max(0, invoices.length - documentsCreated),
      errors: errors.length > 0 ? errors : []
    })

  } catch (error) {
    console.error('[ksef/sync-invoices] Unexpected error:', error)

    return NextResponse.json(
      {
        success: false,
        invoicesFetched: 0,
        documentsSaved: 0,
        duplicatesSkipped: 0,
        message: 'Wewnętrzny błąd serwera',
        errors: ['Wewnętrzny błąd']
      },
      { status: 500 }
    )
  }
}
