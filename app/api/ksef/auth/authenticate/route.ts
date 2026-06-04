import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { KsefClient, createKsefClient } from '@/lib/ksef/ksef-client'

/**
 * POST /api/ksef/auth/authenticate
 * 
 * Authenticates with KSeF using certificate
 * Public endpoint - processes client's certificate authorization
 */
export async function POST(request: NextRequest) {
  const supabase = createServiceRoleClient()

  try {
    const { session_id, certificate_path, password } = await request.json()

    if (!session_id || !certificate_path || !password) {
      return NextResponse.json(
        { error: 'Brak wymaganych danych' },
        { status: 400 }
      )
    }

    // Get session
    const { data: session, error: sessionError } = await supabase
      .from('ksef_auth_sessions')
      .select('id, session_id, company_id, nip, status, expires_at')
      .eq('session_id', session_id)
      .single()

    if (sessionError || !session) {
      return NextResponse.json(
        { error: 'Sesja nie znaleziona' },
        { status: 404 }
      )
    }

    // Check if expired
    const now = new Date()
    const expiresAt = new Date(session.expires_at)
    if (now > expiresAt) {
      return NextResponse.json(
        { error: 'Sesja wygasła' },
        { status: 410 }
      )
    }

    // Check if already authorized
    if (session.status === 'authorized') {
      return NextResponse.json(
        { error: 'Ta sesja została już autoryzowana' },
        { status: 400 }
      )
    }

    // Get company details
    const { data: company } = await supabase
      .from('companies')
      .select('id, name, nip')
      .eq('id', session.company_id)
      .single()

    if (!company) {
      return NextResponse.json(
        { error: 'Firma nie znaleziona' },
        { status: 404 }
      )
    }

    // TODO: Integrate with actual KSeF API v2.0
    // This is a placeholder for the real certificate-based authentication
    // Real implementation would:
    // 1. Load certificate from path
    // 2. Verify certificate validity
    // 3. Authenticate with KSeF using certificate
    // 4. Get session token from KSeF
    // 5. Store encrypted session token for future API calls

    // For now, create a mock successful response
    console.log('[v0] Certificate authentication requested:', {
      sessionId: session_id,
      nip: session.nip,
      companyName: company.name,
      certificatePath: certificate_path,
      // password is not logged for security
    })

    // Update session status to authorized
    const { error: updateError } = await supabase
      .from('ksef_auth_sessions')
      .update({
        status: 'authorized',
        completed_at: new Date().toISOString(),
      })
      .eq('id', session.id)

    if (updateError) {
      console.error('Error updating session:', updateError)
      return NextResponse.json(
        { error: 'Błąd aktualizacji sesji' },
        { status: 500 }
      )
    }

    // Create or update KSeF integration
    // TODO: Implement proper integration creation with real KSeF session token
    const { error: integrationError } = await supabase
      .from('ksef_integrations')
      .upsert({
        company_id: session.company_id,
        nip: company.nip,
        enabled: true,
        environment: 'production',
        auth_method: 'certificate',
        can_receive_invoices: true,
        can_send_invoices: false,
        connection_status: 'connected',
        last_verified_at: new Date().toISOString(),
      })
      .eq('company_id', session.company_id)

    if (integrationError) {
      console.error('Error creating integration:', integrationError)
      return NextResponse.json(
        { error: 'Błąd tworzenia integracji' },
        { status: 500 }
      )
    }

    return NextResponse.json({
      success: true,
      message: 'Autentykacja przebiegła pomyślnie',
      company: {
        id: company.id,
        name: company.name,
        nip: company.nip,
      },
    })
  } catch (error) {
    console.error('Authentication error:', error)
    return NextResponse.json(
      { error: 'Błąd serwera' },
      { status: 500 }
    )
  }
}
