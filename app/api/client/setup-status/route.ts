import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { computeSetupSteps, type SetupFacts } from '@/lib/client/setup-steps'
import { inboxAddress } from '@/lib/email/inbound-core'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

/**
 * GET /api/client/setup-status?company_id=…
 * Postęp konfiguracji konta firmy dla pulpitu klienta (pasek „Dokończ konfigurację”):
 * KSeF, dane firmy, rachunek bankowy, adres do faktur z maila.
 */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('company_id')
  const g = await requireCompanyAccess(companyId)
  if (g.error) return g.error
  const supabase = createServiceRoleClient()

  const [company, ksef, accounts] = await Promise.all([
    supabase.from('companies').select('*').eq('id', companyId!).maybeSingle(),
    supabase
      .from('ksef_integrations')
      .select('connection_status, can_receive_invoices, can_send_invoices, enabled')
      .eq('company_id', companyId!)
      .maybeSingle(),
    supabase.from('company_bank_accounts').select('id, status').eq('company_id', companyId!),
  ])
  if (company.error)
    return NextResponse.json(
      { error: safeErrorText(company.error?.message) },
      { status: safeErrorStatus(company.error?.message) },
    )
  const c = (company.data ?? {}) as Record<string, unknown>

  const facts: SetupFacts = {
    ksefConnected:
      ksef.data?.connection_status === 'connected' &&
      !!(ksef.data?.can_receive_invoices || ksef.data?.can_send_invoices),
    ksefStarted: !!ksef.data?.enabled || !!ksef.data?.connection_status,
    companyComplete: !!(c.nip && (c.street || c.address) && c.city && c.postal_code && c.tax_form),
    bankAccount: (accounts.data ?? []).some((a: { status?: string | null }) => a.status !== 'rejected'),
    emailInbox: !!c.invoice_inbox_token,
    emailAddress: c.invoice_inbox_token ? inboxAddress(String(c.invoice_inbox_token)) : null,
  }
  return NextResponse.json(computeSetupSteps(facts, companyId!))
}
