import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { generateRandomString } from '@/lib/security/encryption'
import { requireCompanyAccess } from '@/lib/auth/company-access'

/**
 * POST /api/ksef/auth/generate-link
 * 
 * Generates a public authentication link for a KSeF client to authorize access
 * Called from the accounting firm's integration page
 * 
 * Request body:
 * {
 *   company_id: string   // Company to authorize
 * }
 * 
 * Response:
 * {
 *   authUrl: string      // Public link to send to client
 *   sessionId: string    // Session ID for tracking
 *   expiresAt: string    // When the link expires
 * }
 */
export async function POST(request: NextRequest) {
  const __b = await request.clone().json().catch(() => ({}))
  const __g = await requireCompanyAccess(__b?.company_id, { permission: 'ksef' })
  if (__g.error) return __g.error
  const supabase = createServiceRoleClient()
  
  try {
    const { company_id } = await request.json()
    
    if (!company_id) {
      return NextResponse.json(
        { error: 'Brak identyfikatora firmy' },
        { status: 400 }
      )
    }
    
    // Verify company exists
    const { data: company, error: companyError } = await supabase
      .from('companies')
      .select('id, nip, name')
      .eq('id', company_id)
      .single()
    
    if (companyError || !company) {
      return NextResponse.json(
        { error: 'Firma nie znaleziona' },
        { status: 404 }
      )
    }
    
    if (!company.nip) {
      return NextResponse.json(
        { error: 'Firma nie ma uzupełnionego NIP' },
        { status: 400 }
      )
    }
    
    // Generate session
    const sessionId = generateRandomString(32)
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000)
    
    // Create auth session
    const { data: session, error: sessionError } = await supabase
      .from('ksef_auth_sessions')
      .insert({
        session_id: sessionId,
        company_id,
        nip: company.nip,
        status: 'pending',
        expires_at: expiresAt.toISOString(),
      })
      .select('id, session_id, expires_at')
      .single()
    
    if (sessionError || !session) {
      console.error('Error creating session:', sessionError)
      return NextResponse.json(
        { error: 'Błąd podczas tworzenia sesji' },
        { status: 500 }
      )
    }
    
    // Generate public auth URL
    const baseUrl = process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000'
    const authUrl = `${baseUrl}/ksef/auth/${sessionId}`
    
    return NextResponse.json({
      authUrl,
      sessionId,
      expiresAt: expiresAt.toISOString(),
      message: `Link wygasa za 24 godziny`
    })
    
  } catch (error) {
    console.error('Error generating auth link:', error)
    return NextResponse.json(
      { error: 'Błąd serwera' },
      { status: 500 }
    )
  }
}
