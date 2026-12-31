import { apiError } from '@/lib/http/api-errors'
import { NextResponse, after } from 'next/server'
import { autoMoveProtocolDocuments } from '@/lib/documents/protocol-move'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { getSessionUser } from '@/lib/session'
import {
  companyBasics,
  contractorRepresentative,
  ensureExplicitOwnWriters,
  pendingWriterInvites,
  protocolInvoices,
  writerClientNip,
  writerMemberships,
  writerProjects,
} from '@/lib/invoicing/site-protocols-server'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'
export const maxDuration = 300

/**
 * GET /api/protokolant — panel protokolanta: firmy, dla których sporządza protokoły,
 * i jego własne protokoły (z numerem faktury, gdy firma ją wystawiła). Nic więcej z danych firm.
 */
export async function GET() {
  const user = await getSessionUser()
  if (!user) return apiError(401, 'login')
  // Uprawnienie „Protokoły” w Dostępach firmy: panel tej firmy pojawia się sam
  await ensureExplicitOwnWriters(user).catch(() => null)
  const [memberships, invitations] = await Promise.all([writerMemberships(user.id), pendingWriterInvites(user.email)])
  if (!memberships.length)
    return NextResponse.json(
      { companies: [], protocols: [], invitations },
      { headers: { 'Cache-Control': 'no-store' } },
    )
  const writerIds = memberships.map(m => m.id)
  const [projects, { data: requests }] = await Promise.all([
    writerProjects(writerIds),
    createServiceRoleClient()
      .from('protocol_project_requests')
      .select('id, writer_id, project_name, note, status, created_at, decided_at')
      .in('writer_id', writerIds)
      .order('created_at', { ascending: false })
      .limit(50),
  ])
  // Protokolant widzi tylko projekty, które firma mu przypisała, i swoje prośby o dostęp
  const companies = await Promise.all(
    memberships.map(async m => ({
      company_id: m.company_id,
      company_name: m.company_name,
      writer_id: m.id,
      defaults: m.defaults,
      // Własna firma (Właściciel / uprawnienie „Protokoły”): wszystkie projekty, „Dodaj projekt” bez zleceniodawcy z zaproszenia
      internal: m.defaults?.internal === '1',
      contractor: await companyBasics(m.company_id),
      contractor_rep: await contractorRepresentative(m.company_id),
      projects: projects.get(m.id) ?? [],
      requests: (requests ?? []).filter(r => r.writer_id === m.id).map(({ writer_id: _w, ...r }) => r),
    })),
  )
  // Protokoły wgrane przez firmę do „Moje dokumenty”: przenoszą się w tle do Protokołów (widać je po odświeżeniu)
  after(async () => {
    for (const cid of new Set(memberships.map(m => m.company_id))) await autoMoveProtocolDocuments(cid).catch(() => 0)
  })
  const COLS =
    'id, company_id, project_id, number, status, protocol_date, site, client_name, client_nip, net_total, invoice_id, ksef_invoice_id, reject_reason, updated_at, number_seq'
  const { data: ownRows, error } = await createServiceRoleClient()
    .from('site_protocols')
    .select(COLS)
    .in(
      'writer_id',
      memberships.map(m => m.id),
    )
    .order('protocol_date', { ascending: false })
    .limit(500)
  // Wszystkie protokoły jego zleceniodawcy w tej firmie (ten sam NIP co w zaproszeniu), także od innych protokolantów i przeniesione z dokumentów
  const byNip = await Promise.all(
    memberships.map(async m => {
      const nip = writerClientNip(m.defaults)
      if (!nip) return []
      const { data: rows } = await createServiceRoleClient()
        .from('site_protocols')
        .select(COLS)
        .eq('company_id', m.company_id)
        .neq('status', 'draft')
        .not('client_nip', 'is', null)
        .limit(500)
      return (rows ?? []).filter(r => String(r.client_nip ?? '').replace(/[^0-9A-Za-z]/g, '') === nip)
    }),
  )
  const seen = new Set<string>()
  const data = [...(ownRows ?? []), ...byNip.flat()]
    .filter(r => (seen.has(r.id as string) ? false : (seen.add(r.id as string), true)))
    .sort(
      (a, b) =>
        String(b.protocol_date).localeCompare(String(a.protocol_date)) ||
        Number(b.number_seq ?? 0) - Number(a.number_seq ?? 0),
    )
    .map(({ client_nip: _n, number_seq: _s, ...r }) => r)
  if (error)
    return NextResponse.json({ error: safeErrorText(error?.message) }, { status: safeErrorStatus(error?.message) })
  const invoices = await protocolInvoices(
    data as { id: string; company_id: string; invoice_id: string | null; ksef_invoice_id: string | null }[],
  )
  const names = new Map(memberships.map(m => [m.company_id, m.company_name]))
  return NextResponse.json(
    {
      companies,
      invitations,
      protocols: (data ?? []).map(({ invoice_id: _i, ksef_invoice_id: _k, ...r }) => {
        const inv = invoices.get(r.id as string)
        // Protokolant widzi fakturę dopiero, gdy firma ją wystawi (szkic jest wewnętrzny)
        return {
          ...r,
          net_total: Number(r.net_total ?? 0),
          company_name: names.get(r.company_id as string) ?? '',
          invoice:
            inv && ['issued', 'paid'].includes(inv.status)
              ? {
                  number: inv.number,
                  gross_total: inv.gross_total,
                  currency: inv.currency,
                  from_ksef: inv.from_ksef,
                  ksef_number: inv.ksef_number ?? null,
                  other_numbers: [...inv.other_numbers, ...inv.corrections.map(c => `korekta ${c}`)],
                  refs: inv.refs.map(x => ({ id: x.id, number: x.number, correction: x.correction })),
                }
              : null,
        }
      }),
    },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}
