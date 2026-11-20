// API Endpoint: /api/financial/metrics
// Fetch financial metrics for current and past months

import { NextResponse, NextRequest } from 'next/server'
import { FinancialCalculator } from '@/lib/financial/calculator'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'

export async function GET(request: NextRequest) {
  const __g = await requireCompanyAccess(new URL(request.url).searchParams.get('companyId'), { view: 'finance' })
  if (__g.error) return __g.error
  try {
    // Get company_id from query
    const searchParams = request.nextUrl.searchParams
    const companyId = searchParams.get('companyId')

    if (!companyId) {
      return NextResponse.json({ error: 'companyId is required' }, { status: 400 })
    }

    const months = parseInt(searchParams.get('months') || '12', 10)

    const calculator = new FinancialCalculator(companyId)
    const trend = await calculator.getMetricsTrend(Math.min(months, 36)) // Max 36 months

    if (!trend || trend.length === 0) {
      return NextResponse.json({
        success: true,
        data: [],
        message: 'No financial data available',
      })
    }

    return NextResponse.json({
      success: true,
      data: trend,
      latest: trend[trend.length - 1],
    })
  } catch (error) {
    console.error('[/api/financial/metrics] Error:', error)
    return NextResponse.json(
      {
        error: error instanceof Error ? error.message : 'Unknown error',
      },
      { status: 500 }
    )
  }
}

export async function POST(request: NextRequest) {
  const __b = await request.clone().json().catch(() => ({}))
  const __g = await requireCompanyAccess(__b?.companyId, { view: 'finance' })
  if (__g.error) return __g.error
  try {
    const body = await request.json() as { companyId: string; year: number; month: number }

    if (!body.companyId) {
      return NextResponse.json({ error: 'companyId is required' }, { status: 400 })
    }

    const calculator = new FinancialCalculator(body.companyId)
    const metrics = await calculator.calculateMonthlyMetrics(body.year, body.month)

    return NextResponse.json({
      success: true,
      data: metrics,
    })
  } catch (error) {
    console.error('[/api/financial/metrics POST] Error:', error)
    return NextResponse.json(
      {
        error: error instanceof Error ? error.message : 'Unknown error',
      },
      { status: 500 }
    )
  }
}
