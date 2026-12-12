import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireCompanyAccess, requireSuperAdminUser, requireUser } from '@/lib/auth/company-access'
import { safeErrorText } from '@/lib/security/safe-error'

// POST /api/integrations/requests - Utwórz nowe zgłoszenie integracji
export async function POST(request: NextRequest) {
  {
    const __cid = (await request.clone().json().catch(() => ({})))?.company_id
    const __g = __cid ? await requireCompanyAccess(__cid) : await requireUser()
    if (__g.error) return __g.error
  }
  try {
    const body = await request.json()
    const { system_name, description, priority, contact_email, company_id } = body

    // Walidacja
    if (!system_name || !description || !priority || !contact_email || !company_id) {
      return NextResponse.json(
        { success: false, error: 'Brakujące wymagane pola' },
        { status: 400 }
      )
    }

    // Walidacja priorytetu
    if (!['low', 'medium', 'high'].includes(priority)) {
      return NextResponse.json(
        { success: false, error: 'Niepoprawny priorytet' },
        { status: 400 }
      )
    }

    const supabase = createServiceRoleClient()

    // Pobierz ID użytkownika z sekcji auth (jeśli dostępny)
    // Traktujemy to jako anonimowe zgłoszenie - user_id będzie pusty lub ustawiony później
    const userId = request.headers.get('x-user-id') || null

    // Utwórz zgłoszenie
    const { data: request_data, error } = await supabase
      .from('integration_requests')
      .insert({
        company_id,
        user_id: userId,
        system_name: system_name.trim(),
        description: description.trim(),
        priority,
        contact_email: contact_email.trim(),
        status: 'new',
      })
      .select()
      .single()

    if (error) {
      console.error('[v0] Error creating integration request:', error)
      return NextResponse.json(
        { success: false, error: 'Błąd podczas zapisywania zgłoszenia' },
        { status: 500 }
      )
    }

    // Log dla admina
    console.log('[v0] Integration request created:', {
      id: request_data.id,
      company_id,
      system_name,
      priority,
      created_at: request_data.created_at,
    })

    return NextResponse.json({
      success: true,
      data: request_data,
      message: 'Zgłoszenie zostało zapisane pomyślnie',
    })
  } catch (error) {
    console.error('[v0] Error in integration requests API:', error)
    return NextResponse.json(
      { success: false, error: 'Błąd serwera' },
      { status: 500 }
    )
  }
}

// GET /api/integrations/requests - Pobierz zgłoszenia (dla admina)
export async function GET(request: NextRequest) {
  // Lista zgłoszeń wszystkich firm: tylko panel superadministratora (components/nimda/integration-requests-manager.tsx)
  const __u = await requireSuperAdminUser()
  if (__u.error) return __u.error
  try {
    const { searchParams } = new URL(request.url)
    const companyId = searchParams.get('company_id')
    const status = searchParams.get('status')
    const priority = searchParams.get('priority')
    const limit = parseInt(searchParams.get('limit') || '50')
    const offset = parseInt(searchParams.get('offset') || '0')

    const supabase = createServiceRoleClient()

    let query = supabase
      .from('integration_requests')
      .select('*')
      .order('created_at', { ascending: false })

    // Filtry
    if (companyId) {
      query = query.eq('company_id', companyId)
    }

    if (status) {
      query = query.eq('status', status)
    }

    if (priority) {
      query = query.eq('priority', priority)
    }

    // Paginacja
    query = query.range(offset, offset + limit - 1)

    const { data, error, count } = await query

    if (error) {
      console.error('[v0] Error fetching integration requests:', error)
      return NextResponse.json(
        { success: false, error: safeErrorText(error?.message) },
        { status: 500 }
      )
    }

    return NextResponse.json({
      success: true,
      data: data || [],
      total: count || 0,
    })
  } catch (error) {
    console.error('[v0] Error in GET integration requests:', error)
    return NextResponse.json(
      { success: false, error: 'Błąd serwera' },
      { status: 500 }
    )
  }
}

// PUT /api/integrations/requests - Aktualizuj zgłoszenie
export async function PUT(request: NextRequest) {
  const __u = await requireSuperAdminUser()
  if (__u.error) return __u.error
  try {
    const body = await request.json()
    const { id, status, notes } = body

    if (!id) {
      return NextResponse.json(
        { success: false, error: 'ID zgłoszenia jest wymagane' },
        { status: 400 }
      )
    }

    // Walidacja statusu
    if (status && !['new', 'in_analysis', 'planned', 'rejected', 'completed'].includes(status)) {
      return NextResponse.json(
        { success: false, error: 'Niepoprawny status' },
        { status: 400 }
      )
    }

    const supabase = createServiceRoleClient()

    // Przygotuj dane do aktualizacji
    const updateData: any = {
      updated_at: new Date().toISOString(),
    }

    if (status) updateData.status = status
    if (notes !== undefined) updateData.notes = notes

    // Zaktualizuj zgłoszenie
    const { data: updated, error } = await supabase
      .from('integration_requests')
      .update(updateData)
      .eq('id', id)
      .select()
      .single()

    if (error) {
      console.error('[v0] Error updating integration request:', error)
      return NextResponse.json(
        { success: false, error: 'Błąd podczas aktualizacji zgłoszenia' },
        { status: 500 }
      )
    }

    console.log('[v0] Integration request updated:', {
      id,
      status,
      updated_at: updated.updated_at,
    })

    return NextResponse.json({
      success: true,
      data: updated,
      message: 'Zgłoszenie zostało zaktualizowane',
    })
  } catch (error) {
    console.error('[v0] Error in PUT integration requests:', error)
    return NextResponse.json(
      { success: false, error: 'Błąd serwera' },
      { status: 500 }
    )
  }
}

