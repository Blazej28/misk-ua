import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireSuperAdminUser } from '@/lib/auth/company-access'
import { safeErrorText } from '@/lib/security/safe-error'

// GET - AI suggestions statistics
export async function GET(request: NextRequest) {
  const __u = await requireSuperAdminUser()
  if (__u.error) return __u.error
  try {
    const { searchParams } = new URL(request.url)
    const companyId = searchParams.get('company_id')
    const module = searchParams.get('module')
    const userId = searchParams.get('user_id')
    const dateFrom = searchParams.get('date_from')
    const dateTo = searchParams.get('date_to')

    if (!companyId) {
      return NextResponse.json(
        { success: false, error: 'company_id is required' },
        { status: 400 }
      )
    }

    const supabase = createServiceRoleClient()

    // Pobierz wszystkie sugestie dla firmy z zastosowanymi filtrami
    let query = supabase
      .from('ai_suggestions')
      .select('*')
      .eq('company_id', companyId)

    if (module) query = query.eq('module', module)
    if (userId) query = query.eq('user_id', userId)
    if (dateFrom) query = query.gte('created_at', dateFrom)
    if (dateTo) query = query.lte('created_at', dateTo)

    const { data: suggestions, error } = await query

    if (error) {
      console.error('[v0] Error fetching AI suggestions stats:', error)
      return NextResponse.json(
        { success: false, error: safeErrorText(error?.message) },
        { status: 500 }
      )
    }

    // Oblicz statystyki
    const stats = {
      total: suggestions?.length || 0,
      by_status: {
        pending: 0,
        approved: 0,
        rejected: 0,
        applied: 0,
      },
      by_type: {} as Record<string, number>,
      by_module: {} as Record<string, number>,
      approval_rate: 0,
      application_rate: 0,
      modules_ranked: [] as Array<{ module: string; total: number; approved: number; applied: number }>,
    }

    suggestions?.forEach((suggestion) => {
      // Grupuj po statusie
      if (suggestion.status in stats.by_status) {
        stats.by_status[suggestion.status as keyof typeof stats.by_status]++
      }

      // Grupuj po typie sugestii
      stats.by_type[suggestion.suggestion_type] = (stats.by_type[suggestion.suggestion_type] || 0) + 1

      // Grupuj po module
      stats.by_module[suggestion.module] = (stats.by_module[suggestion.module] || 0) + 1
    })

    // Oblicz wskaźniki
    const approved = stats.by_status.approved + stats.by_status.applied
    if (stats.total > 0) {
      stats.approval_rate = Math.round((approved / stats.total) * 100)
      stats.application_rate = Math.round((stats.by_status.applied / stats.total) * 100)
    }

    // Ranking modułów
    Object.entries(stats.by_module).forEach(([moduleName, total]) => {
      const moduleData = suggestions?.filter((s) => s.module === moduleName) || []
      const moduleApproved = moduleData.filter((s) => s.status === 'approved' || s.status === 'applied').length
      const moduleApplied = moduleData.filter((s) => s.status === 'applied').length

      stats.modules_ranked.push({
        module: moduleName,
        total,
        approved: moduleApproved,
        applied: moduleApplied,
      })
    })

    // Sortuj po liczbie sugestii
    stats.modules_ranked.sort((a, b) => b.total - a.total)

    console.log('[v0] AI suggestions stats calculated:', {
      company_id: companyId,
      total: stats.total,
      approval_rate: stats.approval_rate,
    })

    return NextResponse.json({
      success: true,
      data: stats,
    })
  } catch (error) {
    console.error('[v0] Error in GET AI suggestions stats:', error)
    return NextResponse.json(
      { success: false, error: 'Server error' },
      { status: 500 }
    )
  }
}
