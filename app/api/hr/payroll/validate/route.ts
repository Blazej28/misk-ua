import { readChecked } from '@/lib/supabase/checked'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireHrAccessForPayroll } from '@/lib/hr/access'
import { validatePayrollEntry, validatePayrollList, generateValidationSummary } from '@/lib/payroll-validation'
import { NextRequest, NextResponse } from 'next/server'
import { requireRowCompanyAccess } from '@/lib/auth/company-access'
import { safeErrorText } from '@/lib/security/safe-error'

/**
 * POST /api/hr/payroll/validate - Validate payroll entry or list for anomalies
 */

export async function POST(request: NextRequest) {
  const __b = await request
    .clone()
    .json()
    .catch(() => ({}))
  const __g = await requireRowCompanyAccess('payroll_lists', __b?.payroll_list_id, {
    permission: 'hr',
    module: 'hr',
    write: true,
  })
  if (__g.error) return __g.error
  try {
    const supabase = createServiceRoleClient()

    const body = await request.json()
    const { payroll_list_id, entry_data, validate_list } = body
    const auth = await requireHrAccessForPayroll(payroll_list_id, { write: true })
    if (auth.error) return auth.error

    // Fetch payroll list
    const { data: payroll } = await readChecked(
      supabase.from('payroll_lists').select('*').eq('id', payroll_list_id).single(),
    )

    if (!payroll) {
      return NextResponse.json({ error: 'Payroll list not found' }, { status: 404 })
    }

    // Fetch all entries for this payroll list
    const { data: entries } = await readChecked(
      supabase.from('payroll_entries').select('*').eq('payroll_list_id', payroll_list_id),
    )

    let validationChecks: any[] = []

    if (validate_list) {
      // Validate entire list
      validationChecks = validatePayrollList(payroll, entries || [])
    } else if (entry_data) {
      // Validate single entry
      validationChecks = validatePayrollEntry(entry_data, entries || [])
    }

    const summary = generateValidationSummary(validationChecks)

    // Log validations to database
    if (validationChecks.length > 0) {
      await supabase.from('payroll_ai_validations').insert(
        validationChecks.map(check => ({
          company_id: payroll.company_id,
          payroll_list_id,
          validation_type: check.type,
          severity: check.severity,
          message: check.message,
          suggested_action: check.suggestedAction,
        })),
      )
    }

    return NextResponse.json({
      validations: validationChecks,
      summary,
      total: validationChecks.length,
      errors: validationChecks.filter((c: any) => c.severity === 'error').length,
      warnings: validationChecks.filter((c: any) => c.severity === 'warning').length,
    })
  } catch (error: any) {
    console.error('Validation error:', error)
    return NextResponse.json({ error: safeErrorText(error?.message) || 'Validation failed' }, { status: 500 })
  }
}
