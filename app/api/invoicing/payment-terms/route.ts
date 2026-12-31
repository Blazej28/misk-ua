import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany, dbError } from '@/lib/invoicing/api-guard'
import { cleanPaymentRule } from '@/lib/invoicing/payment-terms'
import { loadPaymentTerms } from '@/lib/invoicing/payment-terms-server'
import { PT_T } from '@/lib/invoicing/payment-terms-texts'

export const dynamic = 'force-dynamic'

const cleanKey = (v: unknown) => {
  const k = typeof v === 'string' ? v.trim().slice(0, 300) : ''
  return /^(nip|tax|name):.+/.test(k) ? k : null
}

/** GET ?company_id= – indywidualne terminy płatności kontrahentów (z umów). */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('company_id')
  const g = await guardCompany(companyId)
  if (g.error) return g.error
  return NextResponse.json({ terms: await loadPaymentTerms(companyId!) })
}

/** PUT { company_id, contractor_key, contractor_name, rule, note } – zapis reguły kontrahenta. */
export async function PUT(request: NextRequest) {
  const b = await request.json().catch(() => ({}))
  const g = await guardCompany(b.company_id, 'invoices', undefined, undefined, true)
  if (g.error)
    return NextResponse.json(
      { error: g.error.status === 403 ? PT_T.noRole : PT_T.noAccess },
      { status: g.error.status },
    )
  const key = cleanKey(b.contractor_key)
  const rule = cleanPaymentRule(b.rule)
  if (!key || !rule) return NextResponse.json({ error: PT_T.invalid }, { status: 400 })
  const { error } = await createServiceRoleClient()
    .from('contractor_payment_terms')
    .upsert(
      {
        company_id: b.company_id,
        contractor_key: key,
        contractor_name: typeof b.contractor_name === 'string' ? b.contractor_name.slice(0, 300) : null,
        rule,
        note: typeof b.note === 'string' && b.note.trim() ? b.note.trim().slice(0, 500) : null,
        updated_by: g.user.id,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'company_id,contractor_key' },
    )
  if (error) return dbError(error.message)
  return NextResponse.json({ ok: true, rule })
}

/** DELETE ?company_id=&key= – powrót do zwykłego terminu z Ustawień faktur. */
export async function DELETE(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('company_id')
  const g = await guardCompany(companyId, 'invoices', undefined, undefined, true)
  if (g.error)
    return NextResponse.json(
      { error: g.error.status === 403 ? PT_T.noRole : PT_T.noAccess },
      { status: g.error.status },
    )
  const key = cleanKey(request.nextUrl.searchParams.get('key'))
  if (!key) return NextResponse.json({ error: PT_T.invalid }, { status: 400 })
  const { error } = await createServiceRoleClient()
    .from('contractor_payment_terms')
    .delete()
    .eq('company_id', companyId!)
    .eq('contractor_key', key)
  if (error) return dbError(error.message)
  return NextResponse.json({ ok: true })
}
