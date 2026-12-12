import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { createKsefClient, mapKsefInvoiceToDocument, type KsefConfig } from '@/lib/ksef/ksef-client'
import { verifyKsefPermissions } from '@/lib/ksef/verify-permissions'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { safeErrorText } from '@/lib/security/safe-error'

// POST /api/ksef/sync
// Body: { companyId: string, force: boolean }
export async function POST(request: NextRequest) {
  const __b = await request.clone().json().catch(() => ({}))
  const __g = await requireCompanyAccess(__b?.companyId, { permission: 'ksef' })
  if (__g.error) return __g.error
  const startTime = Date.now()
  const supabase = createServiceRoleClient()
  
  try {
    const body = await request.json()
    const { companyId, force = false } = body
    
    if (!companyId) {
      return NextResponse.json(
        { error: 'Brak identyfikatora firmy' },
        { status: 400 }
      )
    }
    
    // Get user from request (in production, verify JWT token)
    // For now, we'll get user_id from the request or use a placeholder
    const authHeader = request.headers.get('x-user-id')
    const userId = authHeader || null
    
    // Check if company exists and user has access
    const { data: companyAccess, error: accessError } = await supabase
      .from('company_users')
      .select('user_id, role')
      .eq('company_id', companyId)
      .maybeSingle()
    
    // Verify permissions before syncing
    const permCheck = await verifyKsefPermissions(companyId, 'receive')
    if (!permCheck.authorized) {
      console.warn(`[v0] KSeF sync blocked: ${permCheck.reason} - ${permCheck.message}`)
      return NextResponse.json(
        { 
          error: safeErrorText(permCheck?.message),
          code: permCheck.reason
        },
        { status: 403 }
      )
    }
    
    // Get company details
    const { data: company, error: companyError } = await supabase
      .from('companies')
      .select('id, name, nip')
      .eq('id', companyId)
      .single()
    
    if (companyError || !company) {
      return NextResponse.json(
        { error: 'Firma nie została znaleziona' },
        { status: 404 }
      )
    }
    
    // Check KSeF integration
    const { data: integration, error: integrationError } = await supabase
      .from('ksef_integrations')
      .select('*')
      .eq('company_id', companyId)
      .single()
    
    if (integrationError || !integration) {
      return NextResponse.json(
        { 
          error: 'Integracja KSeF nie jest skonfigurowana dla tej firmy.',
          code: 'KSEF_NOT_CONFIGURED'
        },
        { status: 400 }
      )
    }
    
    if (!integration.enabled) {
      return NextResponse.json(
        { 
          error: 'Integracja KSeF jest nieaktywna. Włącz ją w ustawieniach.',
          code: 'KSEF_INACTIVE'
        },
        { status: 400 }
      )
    }
    
    // Check if sync is needed (unless force=true)
    if (!force && integration.last_sync_at) {
      const lastSync = new Date(integration.last_sync_at)
      const fifteenMinutesAgo = new Date(Date.now() - 15 * 60 * 1000)
      
      if (lastSync > fifteenMinutesAgo) {
        return NextResponse.json({
          success: true,
          message: 'Synchronizacja nie jest wymagana - ostatnia była mniej niż 15 minut temu',
          lastSyncAt: integration.last_sync_at,
          skipped: true,
          importedCount: 0,
          skippedCount: 0
        })
      }
    }
    
    // Create import log entry
    const { data: importLog, error: logError } = await supabase
      .from('ksef_import_logs')
      .insert({
        company_id: companyId,
        user_id: userId || '00000000-0000-0000-0000-000000000000', // Fallback for service calls
        status: 'in_progress',
        metadata: {
          force,
          triggered_at: new Date().toISOString()
        }
      })
      .select()
      .single()
    
    if (logError) {
      console.error('Failed to create import log:', logError)
      // Continue anyway, logging is not critical
    }
    
    // Prepare KSeF config
    const ksefConfig: KsefConfig = {
      companyId: companyId,
      environment: (integration.environment as 'test' | 'demo' | 'production') || 'test',
      nip: company.nip || '',
      authMethod: integration.auth_method || 'certificate',
      tokenRef: integration.access_token ? 'stored_token' : undefined,
      certificateRef: integration.encrypted_certificate_reference ? 'stored_cert' : undefined,
      canReceiveInvoices: integration.can_receive_invoices,
      canSendInvoices: integration.can_send_invoices
    }
    
    // Create KSeF client and fetch invoices
    const ksefClient = createKsefClient(ksefConfig)
    const syncResult = await ksefClient.fetchIncomingInvoices()
    
    if (!syncResult.success) {
      // Update log with failure
      if (importLog) {
        await supabase
          .from('ksef_import_logs')
          .update({
            status: 'failed',
            finished_at: new Date().toISOString(),
            error_message: syncResult.error
          })
          .eq('id', importLog.id)
      }
      
      return NextResponse.json(
        { 
          error: syncResult.error || 'Błąd podczas pobierania faktur z KSeF',
          code: 'KSEF_FETCH_ERROR'
        },
        { status: 500 }
      )
    }
    
    let importedCount = 0
    let skippedCount = 0
    const errors: string[] = []
    
    // Process each invoice
    for (const invoice of syncResult.invoices) {
      // Check for duplicates by ksef_number
      const { data: existing } = await supabase
        .from('documents')
        .select('id')
        .eq('company_id', companyId)
        .eq('ksef_number', invoice.ksefNumber)
        .maybeSingle()
      
      if (existing) {
        skippedCount++
        continue
      }
      
      // Also check by external_id
      const { data: existingByExternal } = await supabase
        .from('documents')
        .select('id')
        .eq('company_id', companyId)
        .eq('external_id', invoice.ksefNumber)
        .maybeSingle()
      
      if (existingByExternal) {
        skippedCount++
        continue
      }
      
      // Map and insert document
      const documentData = { ...mapKsefInvoiceToDocument(invoice), company_id: companyId }
      
      const { error: insertError } = await supabase
        .from('documents')
        .insert(documentData)
      
      if (insertError) {
        console.error('Failed to insert document:', insertError)
        errors.push(`Błąd przy zapisie faktury ${invoice.invoiceNumber}: ${insertError.message}`)
        continue
      }
      
      importedCount++
    }
    
    // Update last_sync_at in integration
    await supabase
      .from('ksef_integrations')
      .update({
        last_sync_at: new Date().toISOString(),
        connection_status: errors.length > 0 ? 'auth_error' : 'connected'
      })
      .eq('id', integration.id)
    
    // Update import log
    if (importLog) {
      await supabase
        .from('ksef_import_logs')
        .update({
          status: errors.length > 0 ? 'completed' : 'completed',
          finished_at: new Date().toISOString(),
          imported_count: importedCount,
          skipped_count: skippedCount,
          error_message: errors.length > 0 ? errors.join('; ') : null,
          metadata: {
            ...importLog.metadata,
            total_fetched: syncResult.totalCount,
            duration_ms: Date.now() - startTime
          }
        })
        .eq('id', importLog.id)
    }
    
    return NextResponse.json({
      success: true,
      message: importedCount > 0 
        ? `Zaimportowano ${importedCount} nowych faktur z KSeF`
        : 'Brak nowych faktur do zaimportowania',
      importedCount,
      skippedCount,
      totalFetched: syncResult.totalCount,
      lastSyncAt: new Date().toISOString(),
      errors: errors.length > 0 ? errors : undefined
    })
    
  } catch (error) {
    console.error('KSeF sync error:', error)
    return NextResponse.json(
      { 
        error: 'Wystąpił nieoczekiwany błąd podczas synchronizacji',
        details: error instanceof Error ? error.message : 'Unknown error'
      },
      { status: 500 }
    )
  }
}

// GET /api/ksef/sync?companyId=xxx
// Returns sync status and last sync time
export async function GET(request: NextRequest) {
  const __g = await requireCompanyAccess(new URL(request.url).searchParams.get('companyId'), { permission: 'ksef' })
  if (__g.error) return __g.error
  const supabase = createServiceRoleClient()
  
  try {
    const { searchParams } = new URL(request.url)
    const companyId = searchParams.get('companyId')
    
    if (!companyId) {
      return NextResponse.json(
        { error: 'Brak identyfikatora firmy' },
        { status: 400 }
      )
    }
    
    // Get KSeF integration status
    const { data: integration, error: integrationError } = await supabase
      .from('ksef_integrations')
      .select('id, enabled, can_receive_invoices, last_sync_at, connection_status, environment')
      .eq('company_id', companyId)
      .single()
    
    if (integrationError || !integration) {
      return NextResponse.json({
        configured: false,
        message: 'Integracja KSeF nie jest skonfigurowana'
      })
    }
    
    // Check if sync is needed
    let syncNeeded = false
    if (integration.enabled && integration.can_receive_invoices) {
      if (!integration.last_sync_at) {
        syncNeeded = true
      } else {
        const lastSync = new Date(integration.last_sync_at)
        const fifteenMinutesAgo = new Date(Date.now() - 15 * 60 * 1000)
        syncNeeded = lastSync < fifteenMinutesAgo
      }
    }
    
    // Get recent import logs
    const { data: recentLogs } = await supabase
      .from('ksef_import_logs')
      .select('id, started_at, finished_at, status, imported_count, skipped_count, error_message')
      .eq('company_id', companyId)
      .order('started_at', { ascending: false })
      .limit(5)
    
    return NextResponse.json({
      configured: true,
      active: integration.enabled,
      canReceive: integration.can_receive_invoices,
      lastSyncAt: integration.last_sync_at,
      connectionStatus: integration.connection_status,
      environment: integration.environment,
      syncNeeded,
      recentLogs: recentLogs || []
    })
    
  } catch (error) {
    console.error('KSeF status error:', error)
    return NextResponse.json(
      { error: 'Błąd podczas sprawdzania statusu KSeF' },
      { status: 500 }
    )
  }
}
