import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { encryptToken, decryptToken } from '@/lib/security/encryption'

// GET - Fetch KSeF integration for a company
export async function GET(request: NextRequest) {
  const supabase = createServiceRoleClient()
  
  try {
    const { searchParams } = new URL(request.url)
    const companyId = searchParams.get('company_id')
    
    if (!companyId) {
      return NextResponse.json({ error: 'company_id is required' }, { status: 400 })
    }
    
    const { data, error } = await supabase
      .from('ksef_integrations')
      .select('id, company_id, nip, enabled, environment, auth_method, can_receive_invoices, can_send_invoices, connection_status, last_verified_at, last_sync_at, last_error, created_at, updated_at')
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
    
    if (!company_id || !nip) {
      return NextResponse.json({ error: 'company_id and nip are required' }, { status: 400 })
    }
    
    // Check if integration already exists
    const { data: existing } = await supabase
      .from('ksef_integrations')
      .select('id')
      .eq('company_id', company_id)
      .single()
    
    const integrationData: Record<string, unknown> = {
      company_id,
      nip,
      environment: environment || 'test',
      auth_method: auth_method || 'token',
      can_receive_invoices: can_receive_invoices ?? true,
      can_send_invoices: can_send_invoices ?? false,
      enabled: true,
      connection_status: 'not_connected',
      last_error: null,
    }
    
    // Only update token if provided (allows partial updates)
    if (token) {
      try {
        // Encrypt token before storing
        integrationData.encrypted_token = encryptToken(token)
      } catch (encryptError) {
        console.error('Encryption error:', encryptError)
        return NextResponse.json(
          { error: encryptError instanceof Error ? encryptError.message : 'Błąd szyfrowania tokena' },
          { status: 500 }
        )
      }
    }
    
    let result
    if (existing) {
      // Update existing
      const { data, error } = await supabase
        .from('ksef_integrations')
        .update(integrationData)
        .eq('company_id', company_id)
        .select('id, company_id, nip, enabled, environment, auth_method, can_receive_invoices, can_send_invoices, connection_status, last_verified_at, last_sync_at, created_at, updated_at')
        .single()
      
      if (error) throw error
      result = data
    } else {
      // Insert new
      const { data, error } = await supabase
        .from('ksef_integrations')
        .insert(integrationData)
        .select('id, company_id, nip, enabled, environment, auth_method, can_receive_invoices, can_send_invoices, connection_status, last_verified_at, last_sync_at, created_at, updated_at')
        .single()
      
      if (error) throw error
      result = data
    }
    
    return NextResponse.json({ 
      success: true, 
      integration: result,
      message: existing ? 'Integracja zaktualizowana' : 'Integracja utworzona'
    })
    
  } catch (error) {
    console.error('Error saving KSeF integration:', error)
    return NextResponse.json({ error: 'Failed to save integration' }, { status: 500 })
  }
}

// PUT - Test connection (mock for now)
export async function PUT(request: NextRequest) {
  const supabase = createServiceRoleClient()
  
  try {
    const body = await request.json()
    const { company_id, action } = body
    
    if (!company_id) {
      return NextResponse.json({ error: 'company_id is required' }, { status: 400 })
    }
    
    if (action === 'test_connection') {
      // Get integration
      const { data: integration, error: fetchError } = await supabase
        .from('ksef_integrations')
        .select('*')
        .eq('company_id', company_id)
        .single()
      
      if (fetchError || !integration) {
        return NextResponse.json({ 
          success: false, 
          error: 'Nie znaleziono konfiguracji integracji' 
        }, { status: 404 })
      }
      
      // Check if token exists
      if (!integration.encrypted_token) {
        return NextResponse.json({
          success: false,
          message: 'Brak tokena autoryzacji. Najpierw zapisz token.',
        }, { status: 400 })
      }
      
      // Decrypt token to verify it's valid
      try {
        decryptToken(integration.encrypted_token)
      } catch (error) {
        return NextResponse.json({
          success: false,
          message: `Błąd dekryptacji tokena: ${error instanceof Error ? error.message : 'Nieznany błąd'}`,
        }, { status: 400 })
      }
      
      // Token is valid. Real KSeF API test would happen here if client is implemented
      // For now, return that token is saved and awaiting API activation
      return NextResponse.json({
        success: true,
        message: 'Token zapisany poprawnie. Realne połączenie z KSeF wymaga aktywacji klienta API.',
        status: 'not_connected',
      })
    }
    
    return NextResponse.json({ error: 'Unknown action' }, { status: 400 })
    
  } catch (error) {
    console.error('Error testing KSeF connection:', error)
    return NextResponse.json({ error: 'Failed to test connection' }, { status: 500 })
  }
}

// DELETE - Remove integration
export async function DELETE(request: NextRequest) {
  const supabase = createServiceRoleClient()
  
  try {
    const { searchParams } = new URL(request.url)
    const companyId = searchParams.get('company_id')
    
    if (!companyId) {
      return NextResponse.json({ error: 'company_id is required' }, { status: 400 })
    }
    
    const { error } = await supabase
      .from('ksef_integrations')
      .delete()
      .eq('company_id', companyId)
    
    if (error) throw error
    
    return NextResponse.json({ success: true, message: 'Integracja usunieta' })
    
  } catch (error) {
    console.error('Error deleting KSeF integration:', error)
    return NextResponse.json({ error: 'Failed to delete integration' }, { status: 500 })
  }
}
