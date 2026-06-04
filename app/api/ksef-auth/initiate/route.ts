import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'

interface InitiateAuthRequest {
  nip: string
}

interface InitiateAuthResponse {
  success: boolean
  nip: string
  firmName: string
  sessionId: string
  error?: string
}

/**
 * POST /api/ksef-auth/initiate
 * 
 * Initiates KSeF authentication for a company.
 * Returns challenge details for the client to complete authentication.
 */
export async function POST(request: NextRequest): Promise<NextResponse<InitiateAuthResponse>> {
  try {
    const body = await request.json() as InitiateAuthRequest
    const { nip } = body

    // Validate NIP format
    if (!nip || !/^\d{10}$/.test(nip)) {
      return NextResponse.json(
        { success: false, nip: '', firmName: '', sessionId: '', error: 'Podaj prawidłowy NIP (10 cyfr)' },
        { status: 400 }
      )
    }

    const supabase = createServiceRoleClient()

    // Check if company exists with this NIP
    const { data: company, error: companyError } = await supabase
      .from('companies')
      .select('id, name')
      .eq('nip', nip)
      .maybeSingle()

    if (companyError) {
      console.error('[KSeF Auth] Database error:', companyError)
      return NextResponse.json(
        { success: false, nip: '', firmName: '', sessionId: '', error: 'Błąd dostępu do bazy danych' },
        { status: 500 }
      )
    }

    if (!company) {
      // Company not found - create placeholder record for KSeF auth
      // This allows public users to authorize even if not registered yet
      const { data: newCompany, error: createError } = await supabase
        .from('companies')
        .insert({
          nip,
          name: `Firma ${nip}`, // Temporary name
          status: 'pending_ksef_auth',
        })
        .select('id, name')
        .single()

      if (createError) {
        console.error('[KSeF Auth] Error creating company:', createError)
        return NextResponse.json(
          { success: false, nip: '', firmName: '', sessionId: '', error: 'Nie można zarejestrować firmy' },
          { status: 500 }
        )
      }

      // Generate session ID
      const sessionId = generateSessionId()

      // Store auth session for verification
      const { error: sessionError } = await supabase
        .from('ksef_auth_sessions')
        .insert({
          session_id: sessionId,
          company_id: newCompany.id,
          nip,
          status: 'pending',
          created_at: new Date().toISOString(),
        })

      if (sessionError) {
        console.error('[KSeF Auth] Error creating session:', sessionError)
        return NextResponse.json(
          { success: false, nip: '', firmName: '', sessionId: '', error: 'Nie można utworzyć sesji autoryzacji' },
          { status: 500 }
        )
      }

      return NextResponse.json({
        success: true,
        nip,
        firmName: newCompany.name,
        sessionId,
      })
    }

    // Company exists - proceed with authorization
    // Generate session ID
    const sessionId = generateSessionId()

    // Store auth session
    const { error: sessionError } = await supabase
      .from('ksef_auth_sessions')
      .insert({
        session_id: sessionId,
        company_id: company.id,
        nip,
        status: 'pending',
        created_at: new Date().toISOString(),
      })

    if (sessionError) {
      console.error('[KSeF Auth] Error creating session:', sessionError)
      return NextResponse.json(
        { success: false, nip: '', firmName: '', sessionId: '', error: 'Nie można utworzyć sesji autoryzacji' },
        { status: 500 }
      )
    }

    return NextResponse.json({
      success: true,
      nip,
      firmName: company.name,
      sessionId,
    })

  } catch (error) {
    console.error('[KSeF Auth] Error:', error)
    return NextResponse.json(
      { success: false, nip: '', firmName: '', sessionId: '', error: 'Błąd serwera' },
      { status: 500 }
    )
  }
}

/**
 * Generate unique session ID for KSeF auth
 */
function generateSessionId(): string {
  return `ksef_${Date.now()}_${Math.random().toString(36).substring(2, 15)}`
}
