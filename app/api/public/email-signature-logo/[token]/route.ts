import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'

export const dynamic = 'force-dynamic'

/**
 * GET /api/public/email-signature-logo/[token] — logo w stopce maila (obrazek bez logowania, bo otwiera go program pocztowy adresata).
 * Token to losowy UUID stopki (email_signatures.logo_token). Własne logo stopki albo logo firmy z Ustawień faktur.
 */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  if (!/^[0-9a-f-]{36}$/i.test(token)) return new NextResponse(null, { status: 404 })
  const supabase = createServiceRoleClient()
  const { data } = await supabase
    .from('email_signatures')
    .select('company_id, logo_data, show_logo, enabled')
    .eq('logo_token', token)
    .maybeSingle()
  if (!data || !data.enabled || data.show_logo === false) return new NextResponse(null, { status: 404 })
  let logo = data.logo_data as string | null
  if (!logo) {
    const { data: s } = await supabase.from('invoice_settings').select('logo_data').eq('company_id', data.company_id).maybeSingle()
    logo = (s?.logo_data as string | null) ?? null
  }
  const m = logo?.match(/^data:(image\/(?:png|jpeg|webp));base64,(.+)$/)
  if (!m) return new NextResponse(null, { status: 404 })
  return new NextResponse(new Uint8Array(Buffer.from(m[2], 'base64')), {
    headers: { 'Content-Type': m[1], 'Cache-Control': 'public, max-age=86400', 'X-Content-Type-Options': 'nosniff' },
  })
}
