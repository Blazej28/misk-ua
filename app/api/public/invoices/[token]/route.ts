import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { ksefVerificationUrl } from '@/lib/ksef/send-invoices'
import { sha256b64 } from '@/lib/invoicing/invoice-xml'
import { getCompanyModules } from '@/lib/modules/server'

export const dynamic = 'force-dynamic'

/** GET /api/public/invoices/[token] — podgląd faktury z publicznego linku (bez logowania). */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  if (!token || token.length < 16) return NextResponse.json({ error: 'Nieprawidłowy link' }, { status: 404 })
  const supabase = createServiceRoleClient()
  const { data: inv } = await supabase.from('sales_invoices').select('*').eq('share_token', token).maybeSingle()
  if (!inv || inv.status === 'draft') return NextResponse.json({ error: 'Link wygasł albo jest nieprawidłowy' }, { status: 404 })
  const { data: items } = await supabase
    .from('sales_invoice_items')
    .select('id, position, is_before, name, pkwiu, gtu, unit, quantity, unit_price, discount_pct, vat_rate, net, vat, gross')
    .eq('invoice_id', inv.id)
    .order('is_before')
    .order('position')
  // Dopisek o aplikacji: wyłączany w Ustawieniach programu firmy (moduł app_footer)
  const [modules, logo] = await Promise.all([
    getCompanyModules(String(inv.company_id)),
    supabase.from('invoice_settings').select('logo_data').eq('company_id', inv.company_id).maybeSingle(),
  ])
  const appFooter = modules.app_footer
  const seller = (inv.seller ?? {}) as { nip?: string }
  const qr =
    inv.ksef_status === 'accepted' && inv.ksef_number && inv.xml_content && seller.nip
      ? ksefVerificationUrl(seller.nip, String(inv.issue_date), (inv.xml_hash as string) || sha256b64(String(inv.xml_content)))
      : null
  // Tylko dane widoczne na fakturze
  const {
    xml_content: _x,
    ksef_upo: _u,
    created_by: _c,
    share_token: _t,
    ksef_session_ref: _s,
    ksef_invoice_ref: _r,
    ksef_error: _e,
    ...pub
  } = inv
  return NextResponse.json({ invoice: { ...pub, ksef_qr_url: qr, has_xml: !!inv.xml_content, seller_logo: (logo.data?.logo_data as string | null | undefined) ?? null }, items: items ?? [], app_footer: appFooter })
}
