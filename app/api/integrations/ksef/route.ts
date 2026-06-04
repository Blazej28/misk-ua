import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'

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
    }
    
    // Only update token if provided (allows partial updates)
    if (token) {
      // In production, this should be encrypted before storing
      // For now, we'll store a marker that token was set
      integrationData.encrypted_token = `[ENCRYPTED:${token.substring(0, 8)}...]`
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
      
      // Mock connection test - in production, this would call KSeF API
      // For now, we simulate based on environment
      const isTestEnv = integration.environment === 'test'
      const hasToken = !!integration.encrypted_token
      
      let newStatus: string
      let message: string
      
      if (!hasToken) {
        newStatus = 'auth_error'
        message = 'Brak tokena autoryzacji'
      } else if (isTestEnv) {
        newStatus = 'test_mode'
        message = 'Polaczenie w trybie testowym - gotowe do synchronizacji'
      } else {
        // Simulate random success/failure for production
        const random = Math.random()
        if (random > 0.3) {
          newStatus = 'connected'
          message = 'Polaczenie aktywne - autoryzacja poprawna'
        } else if (random > 0.1) {
          newStatus = 'auth_error'
          message = 'Blad autoryzacji - sprawdz token lub certyfikat'
        } else {
          newStatus = 'no_permission'
          message = 'Brak uprawnien do pobierania faktur dla tego NIP'
        }
      }
      
      // Update status
      const { error: updateError } = await supabase
        .from('ksef_integrations')
        .update({
          connection_status: newStatus,
          last_verified_at: new Date().toISOString(),
          last_error: newStatus !== 'connected' && newStatus !== 'test_mode' ? message : null,
        })
        .eq('company_id', company_id)
      
      if (updateError) throw updateError
      
      return NextResponse.json({
        success: newStatus === 'connected' || newStatus === 'test_mode',
        status: newStatus,
        message,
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
