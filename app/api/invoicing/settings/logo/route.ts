import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany, dbError } from '@/lib/invoicing/api-guard'
import { detectFromKsef } from '@/lib/invoicing/ksef-numbering'

export const dynamic = 'force-dynamic'

const MAX = 700_000
const OK = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/

/** GET /api/invoicing/settings/logo?company_id=… — { logo: data URL | null } */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('company_id')
  const g = await guardCompany(companyId)
  if (g.error) return g.error
  const supabase = createServiceRoleClient()
  const { data, error } = await supabase
    .from('invoice_settings')
    .select('logo_data')
    .eq('company_id', companyId!)
    .maybeSingle()
  if (error) return NextResponse.json({ logo: null })
  return NextResponse.json({ logo: (data?.logo_data as string | null) ?? null })
}

/** PUT /api/invoicing/settings/logo — body { company_id, logo: data URL | null } */
export async function PUT(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as { company_id?: string; logo?: string | null }
  const g = await guardCompany(body.company_id, 'invoices', undefined, undefined, true)
  if (g.error) return g.error
  const logo = body.logo ?? null
  if (logo !== null && (typeof logo !== 'string' || logo.length > MAX || !OK.test(logo))) {
    return NextResponse.json({ error: 'Logo musi być obrazkiem PNG, JPG lub WebP (do ok. 500 KB).' }, { status: 400 })
  }
  const supabase = createServiceRoleClient()
  const { data: existing } = await supabase
    .from('invoice_settings')
    .select('company_id')
    .eq('company_id', body.company_id!)
    .maybeSingle()
  const now = new Date().toISOString()
  let error
  if (existing) {
    ;({ error } = await supabase
      .from('invoice_settings')
      .update({ logo_data: logo, updated_at: now })
      .eq('company_id', body.company_id!))
  } else {
    // Nowy wiersz ustawień: zachowujemy numerację wykrytą z KSeF (inaczej wpadłby wzór domyślny)
    const detected = await detectFromKsef(supabase, body.company_id!)
    ;({ error } = await supabase.from('invoice_settings').insert({
      company_id: body.company_id,
      logo_data: logo,
      updated_at: now,
      ...(detected ? { number_pattern: detected.pattern, number_reset: detected.reset } : {}),
    }))
  }
  if (error) return dbError(error.message)
  return NextResponse.json({ ok: true, logo })
}
