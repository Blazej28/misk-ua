import { NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'

export async function GET() {
  if (process.env.NODE_ENV === 'production') {
    return NextResponse.json({ error: 'Debug endpoint disabled in production' }, { status: 403 })
  }

  const supabase = createServiceRoleClient()
  
  try {
    // Check if is_test_data column exists by trying to query it
    const { data: taxObligationsTest, error: taxError } = await supabase
      .from('tax_obligations')
      .select('id, company_id, tax_type, period, status, is_test_data, test_batch_id')
      .eq('is_test_data', true)
    
    const { data: taxObligationsAll, error: taxAllError } = await supabase
      .from('tax_obligations')
      .select('id, company_id, tax_type, period, status')
    
    // Monthly accounting periods
    const { data: monthlyPeriodsTest, error: monthlyError } = await supabase
      .from('monthly_accounting_periods')
      .select('id, company_id, period, status, is_test_data, test_batch_id')
      .eq('is_test_data', true)
    
    const { data: monthlyPeriodsAll } = await supabase
      .from('monthly_accounting_periods')
      .select('id, company_id, period, status')
    
    // Documents
    const { data: documentsTest, error: docsError } = await supabase
      .from('documents')
      .select('id, company_id, document_type, period, is_test_data, test_batch_id')
      .eq('is_test_data', true)
    
    const { data: documentsAll } = await supabase
      .from('documents')
      .select('id, company_id, document_type, period')
    
    // Invoices
    const { data: invoicesTest, error: invError } = await supabase
      .from('invoices')
      .select('id, company_id, invoice_number, is_test_data, test_batch_id')
      .eq('is_test_data', true)
    
    const { data: invoicesAll } = await supabase
      .from('invoices')
      .select('id, company_id, invoice_number')
    
    // Approvals
    const { data: approvalsTest, error: appError } = await supabase
      .from('approvals')
      .select('id, company_id, approval_type, is_test_data, test_batch_id')
      .eq('is_test_data', true)
    
    const { data: approvalsAll } = await supabase
      .from('approvals')
      .select('id, company_id, approval_type')
    
    // Check for financial_summaries table (alternative table)
    const { data: financialSummaries, error: fsError } = await supabase
      .from('financial_summaries')
      .select('id, company_id, period, revenue, expenses')
      .limit(10)
    
    // Check for missing_documents table
    const { data: missingDocs, error: mdError } = await supabase
      .from('missing_documents')
      .select('id, company_id, document_type, period')
      .limit(10)
    
    // Get distinct periods and tax types from tax_obligations
    const periods = [...new Set((taxObligationsAll || []).map(t => t.period))].sort()
    const taxTypes = [...new Set((taxObligationsAll || []).map(t => t.tax_type))]
    
    // Count by company
    const byCompany: Record<string, number> = {}
    for (const t of (taxObligationsAll || [])) {
      byCompany[t.company_id] = (byCompany[t.company_id] || 0) + 1
    }
    
    // Count by test_batch_id
    const byBatchId: Record<string, number> = {}
    for (const t of (taxObligationsTest || [])) {
      const batchId = t.test_batch_id || 'null'
      byBatchId[batchId] = (byBatchId[batchId] || 0) + 1
    }
    
    // Check if is_test_data column exists
    const hasIsTestDataColumn = !taxError || !taxError.message?.includes('is_test_data')
    
    return NextResponse.json({
      success: true,
      timestamp: new Date().toISOString(),
      
      // Column check
      hasIsTestDataColumn,
      columnCheckError: taxError?.message,
      
      // Test data counts (if is_test_data column exists)
      testData: {
        taxObligationsCount: taxObligationsTest?.length ?? 0,
        monthlyAccountingPeriodsCount: monthlyPeriodsTest?.length ?? 0,
        documentsCount: documentsTest?.length ?? 0,
        invoicesCount: invoicesTest?.length ?? 0,
        approvalsCount: approvalsTest?.length ?? 0,
      },
      
      // All data counts
      allData: {
        taxObligationsCount: taxObligationsAll?.length ?? 0,
        monthlyAccountingPeriodsCount: monthlyPeriodsAll?.length ?? 0,
        documentsCount: documentsAll?.length ?? 0,
        invoicesCount: invoicesAll?.length ?? 0,
        approvalsCount: approvalsAll?.length ?? 0,
      },
      
      // Alternative tables check
      alternativeTables: {
        financialSummariesCount: financialSummaries?.length ?? 0,
        financialSummariesError: fsError?.message,
        missingDocumentsCount: missingDocs?.length ?? 0,
        missingDocumentsError: mdError?.message,
      },
      
      // Sample data
      sampleTaxObligations: (taxObligationsAll || []).slice(0, 5),
      sampleMonthlyPeriods: (monthlyPeriodsAll || []).slice(0, 5),
      sampleFinancialSummaries: financialSummaries?.slice(0, 5),
      
      // Aggregates
      periods,
      taxTypes,
      byCompany,
      byBatchId,
      
      // Errors
      errors: {
        taxObligations: taxError?.message || taxAllError?.message,
        monthlyPeriods: monthlyError?.message,
        documents: docsError?.message,
        invoices: invError?.message,
        approvals: appError?.message,
      }
    })
  } catch (error) {
    console.error('[debug/test-financial-data] Error:', error)
    return NextResponse.json({
      success: false,
      error: error instanceof Error ? error.message : 'Unknown error',
    }, { status: 500 })
  }
}
