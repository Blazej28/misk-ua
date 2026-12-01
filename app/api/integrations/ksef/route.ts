import { KSEF_GRANT_TARGET, KSEF_PORTAL_URL } from '@/lib/ksef/grant-target'
import { getRequestUser } from '@/lib/session'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { createKsefClient } from '@/lib/ksef/ksef-client'
import { requireCompanyAccess, requireUser } from '@/lib/auth/company-access'
import { normalizeSubjects } from '@/lib/ksef/subjects'
import { KSEF_START_DATE } from '@/lib/ksef/metadata'

// Allow up to 60 seconds for KSeF authentication (Vercel Pro limit)
// Hobby plan limited to 10 seconds, so full auth would timeout
export const maxDuration = 60

// GET - Fetch KSeF integration for a company
export async function GET(request: NextRequest) {
  {
    const __cid = new URL(request.url).searchParams.get('company_id')
    const __g = __cid ? await requireCompanyAccess(__cid) : await requireUser()
    if (__g.error) return __g.error
  }
  const supabase = createServiceRoleClient()
  
  try {
    const { searchParams } = new URL(request.url)
    let companyId = searchParams.get('company_id')
    
    // If company_id not provided, get from authenticated user
    if (!companyId) {
      // Create regular client to get user from session
      const { createClient } = await import('@/lib/supabase/server')
      const userClient = createServiceRoleClient()
      const user = await getRequestUser(userClient)
      
      if (!user) {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
      }
      
      // Get user's company
      const { data: cu } = await supabase
        .from('company_users')
        .select('company_id')
        .eq('user_id', user.id)
        .limit(1)
      
      if (!cu?.length) {
        return NextResponse.json({ error: 'Brak przypisanej firmy' }, { status: 403 })
      }
      
      companyId = cu[0].company_id
    }
    
    const { data, error } = await supabase
      .from('ksef_integrations')
      .select('id, company_id, nip, enabled, environment, auth_method, can_receive_invoices, can_send_invoices, connection_status, last_verified_at, last_sync_at, last_error, created_at, updated_at, sync_subject_types, sync_start_date')
      .eq('company_id', companyId)
      .single()
    
    if (error && error.code !== 'PGRST116') { // PGRST116 = no rows returned
      throw error
    }
    
    // Never return encrypted_token or encrypted_certificate_reference
    return NextResponse.json({ integration: data || null })
    
  } catch (error) {
    console.error('Error fetching KSeF integration:', error)
    return NextResponse.json({ error: 'Failed to fetch integration' }, { status: 500 })
  }
}

// POST - Create or update KSeF integration
export async function POST(request: NextRequest) {
  const __b = await request.clone().json().catch(() => ({}))
  const __g = await requireCompanyAccess(__b?.company_id, { permission: 'ksef' })
  if (__g.error) return __g.error
  const supabase = createServiceRoleClient()
  
  try {
    const body = await request.json()
    const {
      company_id,
      nip,
      environment,
      auth_method,
      token,
      can_receive_invoices,
      can_send_invoices,
    } = body
    
    console.log('[v0] KSeF POST - Received request for company_id:', company_id)
    console.log('[v0] KSeF POST - Has token:', !!token)
    
    if (!company_id) {
      return NextResponse.json(
        { error: 'Brak identyfikatora firmy (company_id). Upewnij się, że firma jest wybrana.' },
        { status: 400 }
      )
    }

    if (!nip || nip.trim() === '') {
      return NextResponse.json(
        { error: 'Firma nie ma uzupełnionego NIP. Uzupełnij NIP firmy w ustawieniach zanim skonfigurujesz KSeF.' },
        { status: 400 }
      )
    }
    
    // Check if integration already exists
    const { data: existing, error: existingError } = await supabase
      .from('ksef_integrations')
      .select('id')
      .eq('company_id', company_id)
      .single()
    
    console.log('[v0] KSeF POST - Existing integration:', existing ? 'YES (will UPDATE)' : 'NO (will INSERT)')
    if (existingError && existingError.code !== 'PGRST116') {
      console.error('[v0] KSeF POST - Error checking existing:', existingError)
    }
    
    const integrationData: Record<string, unknown> = {
      company_id,
      nip,
      environment: environment || 'production',
      auth_method: auth_method || 'token',
      enabled: true,
      connection_status: 'not_connected',
      last_error: null,
    }
    
    // Only set permissions if explicitly provided, don't override existing ones
    if (can_receive_invoices !== undefined) {
      integrationData.can_receive_invoices = can_receive_invoices
    }
    if (can_send_invoices !== undefined) {
      integrationData.can_send_invoices = can_send_invoices
    }
    
    console.log('[v0] KSeF POST - Integration data to save:', {
      ...integrationData,
      token_provided: !!token,
    })
    
    // Only update token if provided (allows partial updates)
    if (token) {
      try {
        integrationData.access_token = token
      } catch (tokenError) {
        console.error('[KSeF POST] Token error:', tokenError)
        return NextResponse.json(
          { error: `Błąd tokena: ${tokenError instanceof Error ? tokenError.message : 'Nieznany błąd'}` },
          { status: 500 }
        )
      }
    }
    
    let result
    if (existing) {
      // Update existing
      console.log('[v0] KSeF POST - Updating existing integration...')
      try {
        const { data, error } = await supabase
          .from('ksef_integrations')
          .update(integrationData)
          .eq('company_id', company_id)
          .select('id, company_id, nip, enabled, environment, auth_method, can_receive_invoices, can_send_invoices, connection_status, encrypted_token, last_verified_at, last_sync_at, last_error, created_at, updated_at')
          .single()
        
        if (error) {
          console.error('[v0] KSeF POST - Update error:', {
            message: error.message,
            code: error.code,
            details: error.details,
            hint: error.hint
          })
          return NextResponse.json({
            success: false,
            message: `Błąd aktualizacji: ${error.message}`,
            code: error.code,
            details: error.details,
            hint: error.hint,
          }, { status: 500 })
        }
        console.log('[v0] KSeF POST - Update successful, result id:', data?.id)
        result = data
      } catch (dbException: any) {
        console.error('[v0] KSeF POST - Update exception:', dbException.message)
        return NextResponse.json({
          success: false,
          message: `Wyjątek bazy danych: ${dbException.message}`,
        }, { status: 500 })
      }
    } else {
      // Insert new
      console.log('[v0] KSeF POST - Inserting new integration...')
      try {
        const { data, error } = await supabase
          .from('ksef_integrations')
          .insert(integrationData)
          .select('id, company_id, nip, enabled, environment, auth_method, can_receive_invoices, can_send_invoices, connection_status, encrypted_token, last_verified_at, last_sync_at, last_error, created_at, updated_at')
          .single()
        
        if (error) {
          console.error('[v0] KSeF POST - Insert error:', {
            message: error.message,
            code: error.code,
            details: error.details,
            hint: error.hint
          })
          return NextResponse.json({
            success: false,
            message: `Błąd insertu: ${error.message}`,
            code: error.code,
            details: error.details,
            hint: error.hint,
          }, { status: 500 })
        }
        console.log('[v0] KSeF POST - Insert successful, result id:', data?.id)
        result = data
      } catch (dbException: any) {
        console.error('[v0] KSeF POST - Insert exception:', dbException.message)
        return NextResponse.json({
          success: false,
          message: `Wyjątek bazy danych: ${dbException.message}`,
        }, { status: 500 })
      }
    }
    
    console.log('[v0] KSeF POST - Returning success response')
    return NextResponse.json({ 
      success: true, 
      integration: result,
      message: existing ? 'Integracja zaktualizowana' : 'Integracja utworzona',
      tokenSaved: !!result?.access_token,
    })
    
  } catch (error) {
    console.error('[v0] KSeF POST - Unexpected error:', error)
    
    // Obsłuż typowy błąd Supabase z nieprawidłowym UUID
    let errorMessage = 'Nieznany błąd'
    
    if (error instanceof Error) {
      errorMessage = error.message
    } else if (typeof error === 'object' && error !== null && 'message' in error) {
      const errObj = error as Record<string, any>
      errorMessage = typeof errObj.message === 'string' ? errObj.message : JSON.stringify(errObj)
    } else {
      errorMessage = String(error)
    }
    
    if (errorMessage.includes('invalid input syntax for type uuid')) {
      return NextResponse.json(
        { error: 'Identyfikator firmy ma nieprawidłowy format. Firma musi być zapisana w bazie danych przed konfiguracj�������������� KSeF.' },
        { status: 400 }
      )
    }
    if (errorMessage.includes('violates foreign key constraint')) {
      return NextResponse.json(
        { error: 'Firma nie istnieje w bazie danych. Upewnij się, że firma jest poprawnie zarejestrowana.' },
        { status: 400 }
      )
    }
    
    return NextResponse.json(
      { error: `Błąd zapisu: ${errorMessage}` },
      { status: 500 }
    )
  }
}

// PUT - Test connection (mock for now)
export async function PUT(request: NextRequest) {
  {
    const __cid = (await request.clone().json().catch(() => ({})))?.company_id
    const __g = __cid ? await requireCompanyAccess(__cid, { permission: 'ksef' }) : await requireUser()
    if (__g.error) return __g.error
  }
  const supabase = createServiceRoleClient()
  
  try {
    const body = await request.json()
    let { company_id, action } = body
    
    // If company_id not provided, get from authenticated user
    if (!company_id) {
      const { createClient } = await import('@/lib/supabase/server')
      const userClient = createServiceRoleClient()
      const user = await getRequestUser(userClient)
      
      if (!user) {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
      }
      
      // Get user's company
      const { data: cu } = await supabase
        .from('company_users')
        .select('company_id')
        .eq('user_id', user.id)
        .limit(1)
      
      if (!cu?.length) {
        return NextResponse.json({ error: 'Brak przypisanej firmy' }, { status: 403 })
      }
      
      company_id = cu[0].company_id
    }
    
    // Kreator KSeF: które faktury pobierać i od jakiej daty
    if (action === 'save_sync_settings') {
      const subjects = normalizeSubjects(body.sync_subject_types)
      if (Array.isArray(body.sync_subject_types) && !subjects) {
        return NextResponse.json({ error: 'Zaznacz co najmniej jeden typ faktur' }, { status: 400 })
      }
      const start = body.sync_start_date ? String(body.sync_start_date) : null
      if (start && (!/^\d{4}-\d{2}-\d{2}$/.test(start) || start < KSEF_START_DATE || start > new Date().toISOString().slice(0, 10))) {
        return NextResponse.json({ error: `Data startu musi być między ${KSEF_START_DATE} a dziś` }, { status: 400 })
      }
      const { data: existing } = await supabase.from('ksef_integrations').select('id').eq('company_id', company_id).maybeSingle()
      if (!existing) return NextResponse.json({ error: 'Najpierw podłącz firmę do KSeF' }, { status: 404 })
      const { error } = await supabase
        .from('ksef_integrations')
        .update({ sync_subject_types: subjects, sync_start_date: start, updated_at: new Date().toISOString() })
        .eq('company_id', company_id)
      if (error) return NextResponse.json({ error: error.message }, { status: 500 })
      return NextResponse.json({ success: true, sync_subject_types: subjects, sync_start_date: start })
    }

    if (action === 'test_connection') {
      const supabase = createServiceRoleClient()

      // Get company NIP
      const { data: company } = await supabase
        .from('companies')
        .select('nip, name')
        .eq('id', company_id)
        .single()

      console.log('[KSeF] test_connection NIP:', company?.nip, 'company_id:', company_id)
      if (!company?.nip) {
        return NextResponse.json({ 
          success: false, 
          message: 'Firma nie ma NIP w bazie danych' 
        }, { status: 400 })
      }

      // Check env vars
      if (!process.env.KSEF_CERT_PEM || !process.env.KSEF_CERT_KEY) {
        return NextResponse.json({
          success: false,
          message: 'Brak certyfikatu — skonfiguruj KSEF_CERT_PEM i KSEF_CERT_KEY',
        })
      }

      const client = createKsefClient({
        companyId: company_id,
        nip: company.nip,
        environment: 'production',
        authMethod: 'certificate',
        canReceiveInvoices: true,
        canSendInvoices: true,
      })

      const baseRecord = {
        company_id,
        nip: company.nip,
        enabled: true,
        environment: 'production' as const,
        auth_method: 'certificate' as const,
        last_verified_at: new Date().toISOString(),
        last_connection_test_at: new Date().toISOString(),
      }

      try {
        // ALWAYS do full XAdES auth — this is the only reliable way to check current state
        // This detects: cert expired, permissions removed, permissions changed
        console.log('[KSeF] test_connection: full XAdES auth for NIP:', company.nip)
        const tokens = await client.authenticateXades(company.nip)

        // Auth + permission probe succeeded
        console.log('[KSeF] Result:', {
          canReceive: tokens.canReceiveInvoices,
          canSend: tokens.canSendInvoices,
        })

        // Determine connection_status based on actual permissions
        let connectionStatus: string
        if (tokens.canReceiveInvoices || tokens.canSendInvoices) {
          connectionStatus = 'connected'
        } else {
          // Authenticated but zero permissions — edge case
          connectionStatus = 'no_permission'
        }

        const saveData = {
          ...baseRecord,
          access_token: tokens.accessToken,
          refresh_token: tokens.refreshToken,
          token_valid_until: tokens.validUntil,
          // ALWAYS use fresh values from KSeF — never preserve old values
          can_receive_invoices: tokens.canReceiveInvoices,
          can_send_invoices: tokens.canSendInvoices,
          connection_status: connectionStatus,
          certificate_status: 'aktywny',
          last_connection_test_status: 'success',
          last_error: null,
        }

        const { data: saved, error: saveError } = await supabase
          .from('ksef_integrations')
          .upsert(saveData, { onConflict: 'company_id' })
          .select()
          .single()

        if (saveError) {
          console.error('[KSeF] Save failed:', saveError)
          return NextResponse.json({
            success: false,
            message: `Połączenie OK ale błąd zapisu: ${saveError.message}`,
            hint: saveError.hint,
          })
        }

        // Return with clear message about permissions
        const permissionMessage = [
          tokens.canReceiveInvoices ? '✓ Odbieranie faktur' : '✗ Brak uprawnień do odbierania',
          tokens.canSendInvoices ? '✓ Wysyłanie faktur' : '✗ Brak uprawnień do wysyłania',
        ].join(' | ')

        return NextResponse.json({
          success: connectionStatus === 'connected',
          message: connectionStatus === 'connected'
            ? `Połączono — ${permissionMessage}`
            : `Certyfikat aktywny ale brak uprawnień — ${permissionMessage}`,
          canReceiveInvoices: tokens.canReceiveInvoices,
          canSendInvoices: tokens.canSendInvoices,
          integration: saved,
        })

      } catch (authError: any) {
        console.error('[KSeF] Auth failed:', {
          message: authError.message,
          noPermissions: authError.noPermissions,
          certInvalid: authError.certInvalid,
          statusCode: authError.statusCode,
        })

        let connectionStatus: string
        let certificateStatus: string
        let userMessage: string

        if (authError.noPermissions === true || authError.statusCode === 415) {
          // Certificate works but client removed permissions
          connectionStatus = 'no_permission'
          certificateStatus = 'aktywny'
          userMessage = `Uprawnienia zostały usunięte — klient musi ponownie nadać w portalu KSeF (${KSEF_PORTAL_URL}) uprawnienia osobie: ${KSEF_GRANT_TARGET.name}, PESEL ${KSEF_GRANT_TARGET.pesel}`
        } else if (authError.certInvalid === true) {
          // Certificate itself is invalid/expired
          connectionStatus = 'auth_error'
          certificateStatus = 'brak'
          userMessage = `Certyfikat nieważny: ${authError.message}`
        } else {
          // Other error (network, KSeF down, etc.)
          connectionStatus = 'auth_error'
          certificateStatus = 'brak'
          userMessage = `Błąd połączenia: ${authError.message}`
        }

        // Always save the result — even failures update the database
        const saveData = {
          ...baseRecord,
          // Clear tokens if no_permission or auth_error
          ...(authError.noPermissions ? {} : {
            access_token: null,
            refresh_token: null,
            token_valid_until: null,
          }),
          can_receive_invoices: false,
          can_send_invoices: false,
          connection_status: connectionStatus,
          certificate_status: certificateStatus,
          last_connection_test_status: 'failed',
          last_error: authError.message,
        }

        await supabase
          .from('ksef_integrations')
          .upsert(saveData, { onConflict: 'company_id' })

        return NextResponse.json({
          success: false,
          message: userMessage,
          noPermissions: authError.noPermissions === true,
          certInvalid: authError.certInvalid === true,
        })
      }
    }

    return NextResponse.json({
      success: false,
      message: 'Unknown action',
    })
  } catch (error: any) {
    console.error('Error in KSeF integration:', error)
    return NextResponse.json({ 
      error: 'Failed to process KSeF action',
      message: error.message 
    }, { status: 500 })
  }
}

export async function DELETE(request: NextRequest) {
  const __g = await requireCompanyAccess(new URL(request.url).searchParams.get('company_id'), { permission: 'ksef' })
  if (__g.error) return __g.error
  const supabase = createServiceRoleClient()
  
  try {
    const { searchParams } = new URL(request.url)
    const companyId = searchParams.get('company_id')
    
    if (!companyId) {
      return NextResponse.json({ error: 'company_id is required' }, { status: 400 })
    }
    
    try {
      const { error } = await supabase
        .from('ksef_integrations')
        .delete()
        .eq('company_id', companyId)
      
      if (error) {
        console.error('[KSeF] DELETE FAILED:', {
          message: error.message,
          code: error.code,
          details: error.details,
          hint: error.hint,
        })
        return NextResponse.json({
          success: false,
          message: `Błąd usunięcia: ${error.message}`,
          code: error.code,
          details: error.details,
          hint: error.hint,
        }, { status: 500 })
      }
      
      console.log('[KSeF] DELETE OK - Integration removed')
      return NextResponse.json({ success: true, message: 'Integracja usunieta' })
    } catch (dbException: any) {
      console.error('[KSeF] DELETE DB exception:', dbException.message)
      return NextResponse.json({
        success: false,
        message: `Wyjątek bazy danych: ${dbException.message}`,
      }, { status: 500 })
    }
    
  } catch (error) {
    console.error('Error deleting KSeF integration:', error)
    return NextResponse.json({ error: 'Failed to delete integration' }, { status: 500 })
  }
}
