import { NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { getSessionUser } from '@/lib/session'
import { companyBasics, invoiceStatusFor, writerMemberships } from '@/lib/invoicing/site-protocols-server'

export const dynamic = 'force-dynamic'

/**
 * GET /api/protokolant — panel protokolanta: firmy, dla których sporządza protokoły,
 * i jego własne protokoły (z numerem faktury, gdy firma ją wystawiła). Nic więcej z danych firm.
 */
export async function GET() {
  const user = await getSessionUser()
  if (!user) return NextResponse.json({ error: 'Zaloguj się ponownie' }, { status: 401 })
  const memberships = await writerMemberships(user.id)
  if (!memberships.length) return NextResponse.json({ companies: [], protocols: [] })
  const companies = await Promise.all(
    memberships.map(async m => ({ company_id: m.company_id, company_name: m.company_name, writer_id: m.id, defaults: m.defaults, contractor: await companyBasics(m.company_id) })),
  )
  const { data, error } = await createServiceRoleClient()
    .from('site_protocols')
    .select('id, company_id, number, status, protocol_date, site, client_name, net_total, invoice_id, reject_reason, updated_at')
    .in('writer_id', memberships.map(m => m.id))
    .order('protocol_date', { ascending: false })
    .order('number_seq', { ascending: false })
    .limit(500)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  const invoices = await invoiceStatusFor((data ?? []).map(r => r.invoice_id as string | null).filter((x): x is string => !!x))
  const names = new Map(memberships.map(m => [m.company_id, m.company_name]))
  return NextResponse.json(
    {
      companies,
      protocols: (data ?? []).map(({ invoice_id, ...r }) => {
        const inv = invoice_id ? invoices.get(invoice_id as string) : null
        // Protokolant widzi fakturę dopiero, gdy firma ją wystawi (szkic jest wewnętrzny)
        return { ...r, net_total: Number(r.net_total ?? 0), company_name: names.get(r.company_id as string) ?? '', invoice: inv && inv.status === 'issued' ? { number: inv.number, gross_total: inv.gross_total, currency: inv.currency } : null }
      }),
    },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}
