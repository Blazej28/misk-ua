import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany, dbError } from '@/lib/invoicing/api-guard'
import { loadJpkSettings } from '@/lib/jpk/jpk-service'
import { TAX_OFFICES } from '@/lib/jpk/tax-offices'
import { safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

/** GET /api/invoicing/jpk/settings?company_id — dane podatnika do JPK. */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('company_id')
  const g = await guardCompany(companyId, undefined, 'finance')
  if (g.error) return g.error
  try {
    return NextResponse.json({ settings: await loadJpkSettings(companyId!) })
  } catch (e) {
    return dbError((e as Error).message)
  }
}

/** PUT /api/invoicing/jpk/settings */
export async function PUT(request: NextRequest) {
  const b = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const companyId = b.company_id as string | undefined
  const g = await guardCompany(companyId, 'finance', undefined, undefined, true)
  if (g.error) return g.error
  const str = (v: unknown, max = 200) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null)
  const office = str(b.jpk_tax_office, 4)
  if (office && !TAX_OFFICES.some(([code]) => code === office))
    return NextResponse.json({ error: 'Nieznany kod urzędu skarbowego' }, { status: 400 })
  const birth = str(b.jpk_birth_date, 10)
  if (birth && !/^\d{4}-\d{2}-\d{2}$/.test(birth))
    return NextResponse.json({ error: 'Nieprawidłowa data urodzenia' }, { status: 400 })
  const email = str(b.jpk_email)
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
    return NextResponse.json({ error: 'Nieprawidłowy e-mail' }, { status: 400 })
  const row = {
    company_id: companyId,
    jpk_period: b.jpk_period === 'K' ? 'K' : 'M',
    jpk_tax_office: office,
    jpk_taxpayer_kind: b.jpk_taxpayer_kind === 'person' ? 'person' : 'company',
    jpk_first_name: str(b.jpk_first_name, 30),
    jpk_last_name: str(b.jpk_last_name, 81),
    jpk_birth_date: birth,
    jpk_email: email,
    jpk_phone: str(b.jpk_phone, 20),
    jpk_tax_basis: b.jpk_tax_basis === 'issue' ? 'issue' : 'sale',
    updated_at: new Date().toISOString(),
  }
  const { error } = await createServiceRoleClient().from('invoice_settings').upsert(row, { onConflict: 'company_id' })
  if (error) return dbError(error.message)
  return NextResponse.json({ ok: true })
}
