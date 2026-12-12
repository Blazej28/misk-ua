import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { safeErrorText } from '@/lib/security/safe-error'

// GET /api/companies/{id}/team-members
// Pobiera listę członków zespołu firmy
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params
  const g = await requireCompanyAccess(id)
  if (g.error) return g.error
  const supabase = createServiceRoleClient()
  const companyId = id

  if (!companyId) {
    return NextResponse.json(
      { error: 'Missing company ID' },
      { status: 400 }
    )
  }

  try {
    // Pobierz użytkowników przypisanych do firmy
    const { data: companyUsers, error } = await supabase
      .from('company_users')
      .select(`
        id,
        user_id,
        company_id,
        role,
        created_at,
        users:user_id (
          id,
          name,
          email,
          phone,
          avatar_url
        )
      `)
      .eq('company_id', companyId)

    if (error) {
      return NextResponse.json(
        { error: safeErrorText(error?.message) },
        { status: 500 }
      )
    }

    // Mapuj do prostszego formatu
    const members = companyUsers.map((cu: any) => ({
      id: cu.id,
      user_id: cu.user_id,
      company_id: cu.company_id,
      role: cu.role,
      created_at: cu.created_at,
      name: cu.users?.name || 'Unknown',
      email: cu.users?.email || '',
      phone: cu.users?.phone || '',
      avatar_url: cu.users?.avatar_url || '',
    }))

    return NextResponse.json({
      success: true,
      members,
      count: members.length,
    })

  } catch (error) {
    console.error('[v0] Get team members error:', error)
    return NextResponse.json(
      { error: 'Failed to get team members' },
      { status: 500 }
    )
  }
}
