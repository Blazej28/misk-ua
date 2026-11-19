// Financial Calculator - Compute revenue, expenses, profit, margins
// Phase 3: Financial Analytics Engine

import { createServiceRoleClient } from '@/lib/supabase/server'

export interface FinancialMetrics {
  totalRevenue: number
  revenueFromAds: number
  revenueFromInvoices: number
  revenueFromOther: number
  totalExpenses: number
  adSpend: number
  salaryExpenses: number
  operationalExpenses: number
  otherExpenses: number
  netProfit: number
  profitMargin: number // percentage
  adRoi: number // percentage
}

export interface PeriodMetrics extends FinancialMetrics {
  period: Date
  topCustomer?: {
    id: string
    name: string
    revenue: number
    profit: number
  }
}

export class FinancialCalculator {
  private companyId: string
  private supabase = createServiceRoleClient()

  constructor(companyId: string) {
    this.companyId = companyId
  }

  /**
   * Calculate financial metrics for a specific month
   */
  async calculateMonthlyMetrics(year: number, month: number): Promise<PeriodMetrics> {
    const periodStart = new Date(year, month - 1, 1)
    const periodEnd = new Date(year, month, 0)

    const [revenue, expenses] = await Promise.all([
      this.calculateRevenue(periodStart, periodEnd),
      this.calculateExpenses(periodStart, periodEnd),
    ])

    const netProfit = revenue.total - expenses.total
    const profitMargin = revenue.total > 0 ? (netProfit / revenue.total) * 100 : 0
    const adRoi = revenue.fromAds > 0 && expenses.adSpend > 0 ? ((revenue.fromAds - expenses.adSpend) / expenses.adSpend) * 100 : 0

    // Get top customer for this period
    const topCustomer = await this.getTopCustomerForPeriod(periodStart, periodEnd)

    const metrics: PeriodMetrics = {
      period: periodStart,
      totalRevenue: revenue.total,
      revenueFromAds: revenue.fromAds,
      revenueFromInvoices: revenue.fromInvoices,
      revenueFromOther: revenue.fromOther,
      totalExpenses: expenses.total,
      adSpend: expenses.adSpend,
      salaryExpenses: expenses.salary,
      operationalExpenses: expenses.operational,
      otherExpenses: expenses.other,
      netProfit,
      profitMargin,
      adRoi,
      topCustomer,
    }

    // Save to database
    await this.saveMetricsSnapshot(metrics)

    return metrics
  }

  /**
   * Get financial metrics for last N months (for trending)
   */
  async getMetricsTrend(months: number = 12): Promise<PeriodMetrics[]> {
    const now = new Date()
    const metrics: PeriodMetrics[] = []

    for (let i = months - 1; i >= 0; i--) {
      const date = new Date(now.getFullYear(), now.getMonth() - i, 1)
      const monthMetrics = await this.calculateMonthlyMetrics(date.getFullYear(), date.getMonth() + 1)
      metrics.push(monthMetrics)
    }

    return metrics
  }

  /**
   * Calculate revenue breakdown
   */
  private async calculateRevenue(
    periodStart: Date,
    periodEnd: Date
  ): Promise<{ total: number; fromAds: number; fromInvoices: number; fromOther: number }> {
    const { data: revenueSources, error } = await this.supabase
      .from('revenue_sources')
      .select('source_type, amount')
      .eq('company_id', this.companyId)
      .gte('period_start', periodStart.toISOString().split('T')[0])
      .lte('period_end', periodEnd.toISOString().split('T')[0])

    if (error) {
      console.error('[Financial Calculator] Error fetching revenue sources:', error)
      return { total: 0, fromAds: 0, fromInvoices: 0, fromOther: 0 }
    }

    let fromAds = 0
    let fromInvoices = 0
    let fromOther = 0

    for (const source of revenueSources || []) {
      if (source.source_type === 'ads') fromAds += source.amount
      else if (source.source_type === 'invoices') fromInvoices += source.amount
      else fromOther += source.amount
    }

    return {
      total: fromAds + fromInvoices + fromOther,
      fromAds,
      fromInvoices,
      fromOther,
    }
  }

  /**
   * Calculate expense breakdown
   */
  private async calculateExpenses(
    periodStart: Date,
    periodEnd: Date
  ): Promise<{ total: number; adSpend: number; salary: number; operational: number; other: number }> {
    const { data: expenseSources, error } = await this.supabase
      .from('expense_sources')
      .select('expense_type, amount')
      .eq('company_id', this.companyId)
      .gte('period_start', periodStart.toISOString().split('T')[0])
      .lte('period_end', periodEnd.toISOString().split('T')[0])

    if (error) {
      console.error('[Financial Calculator] Error fetching expense sources:', error)
      return { total: 0, adSpend: 0, salary: 0, operational: 0, other: 0 }
    }

    let adSpend = 0
    let salary = 0
    let operational = 0
    let other = 0

    for (const expense of expenseSources || []) {
      if (expense.expense_type === 'ads') adSpend += expense.amount
      else if (expense.expense_type === 'salary') salary += expense.amount
      else if (expense.expense_type === 'operational') operational += expense.amount
      else other += expense.amount
    }

    return {
      total: adSpend + salary + operational + other,
      adSpend,
      salary,
      operational,
      other,
    }
  }

  /**
   * Get top customer by revenue for a period
   */
  private async getTopCustomerForPeriod(
    periodStart: Date,
    periodEnd: Date
  ): Promise<{ id: string; name: string; revenue: number; profit: number } | undefined> {
    const { data: topRevenue, error } = await this.supabase
      .from('revenue_sources')
      .select('customer_id, amount')
      .eq('company_id', this.companyId)
      .gte('period_start', periodStart.toISOString().split('T')[0])
      .lte('period_end', periodEnd.toISOString().split('T')[0])
      .order('amount', { ascending: false })
      .limit(1)

    if (error || !topRevenue || topRevenue.length === 0) {
      return undefined
    }

    const customerId = topRevenue[0].customer_id
    const revenue = topRevenue[0].amount

    if (!customerId) {
      return undefined
    }

    // Get customer info
    const { data: customer } = await this.supabase.from('customers').select('id, name').eq('id', customerId).single()

    // Get associated costs
    const { data: expenses } = await this.supabase
      .from('expense_sources')
      .select('amount')
      .eq('company_id', this.companyId)
      .gte('period_start', periodStart.toISOString().split('T')[0])
      .lte('period_end', periodEnd.toISOString().split('T')[0])

    const totalCost = expenses?.reduce((sum, e) => sum + e.amount, 0) || 0
    const profit = revenue - totalCost

    return {
      id: customerId,
      name: customer?.name || 'Unknown Customer',
      revenue,
      profit,
    }
  }

  /**
   * Save metrics snapshot to database
   */
  private async saveMetricsSnapshot(metrics: PeriodMetrics): Promise<void> {
    const periodMonth = new Date(metrics.period.getFullYear(), metrics.period.getMonth(), 1)

    const { error } = await this.supabase.from('financial_metrics_snapshot').upsert({
      company_id: this.companyId,
      period_month: periodMonth.toISOString().split('T')[0],
      total_revenue: metrics.totalRevenue,
      revenue_from_ads: metrics.revenueFromAds,
      revenue_from_invoices: metrics.revenueFromInvoices,
      revenue_from_other: metrics.revenueFromOther,
      total_expenses: metrics.totalExpenses,
      ad_spend: metrics.adSpend,
      salary_expenses: metrics.salaryExpenses,
      operational_expenses: metrics.operationalExpenses,
      other_expenses: metrics.otherExpenses,
      net_profit: metrics.netProfit,
      profit_margin: metrics.profitMargin,
      ad_roi: metrics.adRoi,
      top_customer_id: metrics.topCustomer?.id,
      top_customer_revenue: metrics.topCustomer?.revenue,
      top_customer_profit: metrics.topCustomer?.profit,
      calculated_at: new Date().toISOString(),
    })

    if (error) {
      console.error('[Financial Calculator] Error saving metrics snapshot:', error)
    }
  }

  /**
   * Calculate customer profitability and update status
   */
  async updateCustomerProfitability(customerId: string, year: number, month: number): Promise<void> {
    const periodStart = new Date(year, month - 1, 1)
    const periodEnd = new Date(year, month, 0)
    const periodMonth = periodStart

    // Get customer revenue
    const { data: revenueData } = await this.supabase
      .from('revenue_sources')
      .select('amount')
      .eq('company_id', this.companyId)
      .eq('customer_id', customerId)
      .gte('period_start', periodStart.toISOString().split('T')[0])
      .lte('period_end', periodEnd.toISOString().split('T')[0])

    const totalRevenue = revenueData?.reduce((sum, r) => sum + r.amount, 0) || 0

    // Get associated costs (ad spend, etc.)
    const { data: costData } = await this.supabase
      .from('expense_sources')
      .select('amount, expense_type')
      .eq('company_id', this.companyId)
      .gte('period_start', periodStart.toISOString().split('T')[0])
      .lte('period_end', periodEnd.toISOString().split('T')[0])

    const adSpend = costData?.filter((e) => e.expense_type === 'ads').reduce((sum, e) => sum + e.amount, 0) || 0
    const totalCost = costData?.reduce((sum, e) => sum + e.amount, 0) || 0

    const grossProfit = totalRevenue - totalCost
    const profitMargin = totalRevenue > 0 ? (grossProfit / totalRevenue) * 100 : 0

    // Determine status
    let status: 'active' | 'at_risk' | 'high_value' | 'unprofitable' = 'active'

    if (profitMargin < -20) status = 'unprofitable'
    else if (profitMargin < 0) status = 'at_risk'
    else if (profitMargin > 40) status = 'high_value'

    // Save to database
    const { error } = await this.supabase.from('customer_profitability').upsert({
      company_id: this.companyId,
      customer_id: customerId,
      period_month: periodMonth.toISOString().split('T')[0],
      total_revenue: totalRevenue,
      ad_spend: adSpend,
      total_cost: totalCost,
      gross_profit: grossProfit,
      profit_margin: profitMargin,
      status,
      calculated_at: new Date().toISOString(),
    })

    if (error) {
      console.error('[Financial Calculator] Error updating customer profitability:', error)
    }
  }
}
