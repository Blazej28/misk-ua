import { apiError } from '@/lib/http/api-errors'
import { APP_LOCALE } from '@/lib/country'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { monthLabelLower } from '@/lib/months'
import { OBLIGATION_LABEL } from '@/lib/office/core'
import { resolveSettledTaxNotices } from '@/lib/tax/payments'
import { notifyOffice } from '@/lib/office/server'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

const pln = (n: number) => n.toLocaleString(APP_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })

/**
 * POST { company_id, ids: [...], undo?: boolean } — klient potwierdza, że zapłacił podatki / składki wysłane przez księgową
 * (np. zanim wyciąg trafi do aplikacji). Biuro dostaje powiadomienie; przypomnienia o tych pozycjach przestają przychodzić.
 * undo=true cofa potwierdzenie.
 */
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({}))
  const companyId: string | undefined = body.company_id
  const g = await requireCompanyAccess(companyId, { view: 'finance', write: true })
  if (g.error) return g.error
  const ids: string[] = (Array.isArray(body.ids) ? body.ids : [])
    .filter((v: unknown): v is string => typeof v === 'string')
    .slice(0, 100)
  if (!ids.length) return NextResponse.json({ error: 'Wybierz pozycję' }, { status: 400 })
  const undo = body.undo === true
  const supabase = createServiceRoleClient()
  const { data, error } = await supabase
    .from('tax_obligations')
    .update(
      undo
        ? { client_paid_at: null, client_paid_by: null }
        : { client_paid_at: new Date().toISOString(), client_paid_by: g.access.user.id },
    )
    .eq('company_id', companyId!)
    .in('id', ids)
    .not('sent_at', 'is', null)
    .select('id, month, tax_type, amount, paid_amount')
  if (error)
    return NextResponse.json({ error: safeErrorText(error?.message) }, { status: safeErrorStatus(error?.message) })
  if (!data?.length) return apiError(404, 'item_not_found')
  if (!undo) {
    await resolveSettledTaxNotices(companyId!).catch(() => undefined)
    const { data: company } = await supabase.from('companies').select('name').eq('id', companyId!).maybeSingle()
    const lines = data.map(
      o =>
        `${OBLIGATION_LABEL[o.tax_type] ?? o.tax_type} za ${monthLabelLower(o.month)} (${pln(Number(o.amount) - Number(o.paid_amount || 0))} PLN)`,
    )
    await notifyOffice(companyId!, {
      title: `${company?.name ?? 'Klient'}: potwierdzenie zapłaty`,
      body: `Klient potwierdził zapłatę: ${lines.join('; ')}. Przelew pojawi się po imporcie wyciągu.`,
      type: 'tax_paid_confirmed',
      metadata: { kind: 'tax_paid_confirmed', obligation_ids: data.map(o => o.id), link: '/tax-obligations/klienci' },
    }).catch(() => 0)
  }
  return NextResponse.json({ ok: true, updated: data.length })
}
