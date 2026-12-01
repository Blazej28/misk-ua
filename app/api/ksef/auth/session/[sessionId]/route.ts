import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'

/**
 * GET /api/ksef/auth/session/[sessionId]
 * 
 * Loads session data for the authentication page
 * Public endpoint - no authentication required
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ sessionId: string }> }
) {
  const { sessionId } = await params
  const supabase = createServiceRoleClient()

  try {
    if (!sessionId) {
      return NextResponse.json(
        { error: 'Brak identyfikatora sesji' },
        { status: 400 }
      )
    }

    // Get session from DB
    const { data: session, error: sessionError } = await supabase
      .from('ksef_auth_sessions')
      .select('id, session_id, company_id, nip, status, expires_at, created_at')
      .eq('session_id', sessionId)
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

    // Get company details
    const { data: company, error: companyError } = await supabase
      .from('companies')
      .select('id, name')
      .eq('id', session.company_id)
      .single()

    if (companyError || !company) {
      return NextResponse.json(
        { error: 'Firma nie znaleziona' },
        { status: 404 }
      )
    }

    return NextResponse.json({
      session: {
        company_name: company.name,
        nip: session.nip,
        status: session.status,
        expires_at: session.expires_at,
        created_at: session.created_at,
      },
    })
  } catch (error) {
    console.error('Error loading session:', error)
    return NextResponse.json(
      { error: 'Błąd serwera' },
      { status: 500 }
    )
  }
}
