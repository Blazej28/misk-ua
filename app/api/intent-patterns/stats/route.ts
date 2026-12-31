import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireSuperAdminUser } from '@/lib/auth/company-access'

// GET /api/intent-patterns/stats - pobierz statystyki użycia intencji
export async function GET(request: NextRequest) {
  const __u = await requireSuperAdminUser() // wzorce całej platformy – tylko superadmin (przegląd 15.12, F-19)
  if (__u.error) return __u.error
  try {
    const supabase = createServiceRoleClient()
    const { searchParams } = new URL(request.url)
    const period = searchParams.get('period') || 'month' // 'month' | 'year' | 'all'

    // Pobierz statystyki z odpowiedniego zakresu czasowego
    let startDate: Date
    const now = new Date()

    if (period === 'year') {
      startDate = new Date(now.getFullYear(), 0, 1) // 1 stycznia bieżącego roku
    } else if (period === 'month') {
      startDate = new Date(now.getFullYear(), now.getMonth(), 1) // 1. dzień bieżącego miesiąca
    } else {
      startDate = new Date(0) // Od początku
    }

    // Pobierz zagregowane statystyki
    const { data: stats, error } = await supabase
      .from('intent_usage_logs')
      .select('intent_type, created_at')
      .gte('created_at', startDate.toISOString())
      .order('created_at', { ascending: false })

    if (error) {
      console.error('Error fetching intent stats:', error)
      return NextResponse.json({ success: false, error: 'Błąd pobierania statystyk' }, { status: 500 })
    }

    // Agreguj po intent_type
    const aggregated: Record<string, { count: number; lastUsed: string | null }> = {}

    for (const log of stats || []) {
      if (!aggregated[log.intent_type]) {
        aggregated[log.intent_type] = { count: 0, lastUsed: null }
      }
      aggregated[log.intent_type].count++
      if (!aggregated[log.intent_type].lastUsed) {
        aggregated[log.intent_type].lastUsed = log.created_at
      }
    }

    // Pobierz też statystyki miesięczne i roczne osobno dla porównania
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1)
    const yearStart = new Date(now.getFullYear(), 0, 1)

    const { data: monthlyStats } = await supabase
      .from('intent_usage_logs')
      .select('intent_type')
      .gte('created_at', monthStart.toISOString())

    const { data: yearlyStats } = await supabase
      .from('intent_usage_logs')
      .select('intent_type')
      .gte('created_at', yearStart.toISOString())

    // Agreguj miesięczne
    const monthlyAggregated: Record<string, number> = {}
    for (const log of monthlyStats || []) {
      monthlyAggregated[log.intent_type] = (monthlyAggregated[log.intent_type] || 0) + 1
    }

    // Agreguj roczne
    const yearlyAggregated: Record<string, number> = {}
    for (const log of yearlyStats || []) {
      yearlyAggregated[log.intent_type] = (yearlyAggregated[log.intent_type] || 0) + 1
    }

    // Połącz wszystkie intencje
    const allIntentTypes = new Set([
      ...Object.keys(monthlyAggregated),
      ...Object.keys(yearlyAggregated),
      'ask_zus_due',
      'ask_vat_due',
      'ask_pit_due',
      'ask_cit_due',
      'ask_ppe_due',
      'ask_pfron_due',
      'ask_all_taxes_due',
      'greeting',
      'help',
      'upload_document',
      'unknown',
    ])

    const result: Array<{
      intent_type: string
      monthly_count: number
      yearly_count: number
      last_used: string | null
    }> = []

    for (const intentType of allIntentTypes) {
      result.push({
        intent_type: intentType,
        monthly_count: monthlyAggregated[intentType] || 0,
        yearly_count: yearlyAggregated[intentType] || 0,
        last_used: aggregated[intentType]?.lastUsed || null,
      })
    }

    // Sortuj po liczbie użyć w miesiącu (malejąco)
    result.sort((a, b) => b.monthly_count - a.monthly_count)

    return NextResponse.json({
      success: true,
      stats: result,
      totals: {
        monthly: monthlyStats?.length || 0,
        yearly: yearlyStats?.length || 0,
      },
      period: {
        month: monthStart.toISOString(),
        year: yearStart.toISOString(),
      },
    })
  } catch (error) {
    console.error('Error in intent stats API:', error)
    return apiError(500, 'server')
  }
}
