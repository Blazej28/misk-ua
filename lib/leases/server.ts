import { hasTaxIdLength } from '@/lib/country/ua/ids'
import { outOfTime } from '@/lib/cron/partial'
import { fetchAllByKey, rowsIn } from '@/lib/supabase/fetch-all'
import { APP_LOCALE } from '@/lib/country'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { emailConfigured, sendEmail } from '@/lib/email/send'
import { notificationEmailHtml } from '@/lib/email/brand-layout'
import { fleetEmails, todayInPoland } from '@/lib/insurance/reminders'
import { daysBetween, formatRegistration } from '@/lib/vehicles/core'
import {
  leaseEndDate,
  leaseProgress,
  leaseTax,
  matchLeaseInvoice,
  parseLeaseInvoice,
  type Lease,
  type LeaseInvoiceRow,
} from './core'
import { withCompany } from '@/lib/company-link'

/**
 * Leasingi — operacje na bazie:
 *   linkLeaseInvoices: faktury leasingowe z KSeF → umowa (i auto): numer umowy, rejestracja/VIN, NIP leasingodawcy,
 *   loadLeases: umowy firmy (albo jednego auta) z fakturami, postępem spłaty i wskazówkami podatkowymi,
 *   runLeaseJobs: codzienny cron — dopasowanie nowych faktur i przypomnienie 30 dni przed końcem umowy.
 */

const LEASING_NAME = '%leas%'

/** Dopasowuje jeszcze nieprzypięte faktury zakupowe od leasingodawców firmy. Nie zmienia auta wybranego ręcznie na fakturze. */
export async function linkLeaseInvoices(companyId: string): Promise<{ checked: number; linked: number }> {
  const supabase = createServiceRoleClient()
  const [ls, cs] = await Promise.all([
    supabase
      .from('leases')
      .select('id, vehicle_id, lessor_nip, contract_number, bought_out_at')
      .eq('company_id', companyId),
    supabase.from('vehicles').select('id, registration, vin, archived_at').eq('company_id', companyId),
  ])
  const leases = ls.data ?? []
  const cars = cs.data ?? []
  if (!cars.length && !leases.length) return { checked: 0, linked: 0 }
  const nips = [...new Set(leases.map(l => (l.lessor_nip ?? '').replace(/\D/g, '')).filter(n => hasTaxIdLength(n)))]
  let q = supabase
    .from('ksef_imported_invoices')
    .select('id, seller_nip, seller_name, vehicle_id, xml_content')
    .eq('company_id', companyId)
    .eq('subject_type', 'Subject2')
    .is('lease_id', null)
    .order('issue_date', { ascending: false })
    .limit(400)
  q = nips.length
    ? q.or(`seller_nip.in.(${nips.join(',')}),seller_name.ilike.${LEASING_NAME}`)
    : q.ilike('seller_name', LEASING_NAME)
  const { data: invs, error } = await q
  if (error) throw new Error(error.message)
  let linked = 0
  for (const inv of invs ?? []) {
    const parsed = parseLeaseInvoice(inv.xml_content as string | null)
    const m = matchLeaseInvoice(
      { seller_nip: inv.seller_nip, vehicle_id: inv.vehicle_id, text: parsed.text },
      leases,
      cars,
    )
    if (!m.leaseId && !m.vehicleId) continue
    // Auto wybrane ręcznie na fakturze ma pierwszeństwo
    if (inv.vehicle_id && m.vehicleId && inv.vehicle_id !== m.vehicleId) continue
    const update: Record<string, string> = {}
    if (m.leaseId) update.lease_id = m.leaseId
    if (!inv.vehicle_id && m.vehicleId) update.vehicle_id = m.vehicleId
    if (!Object.keys(update).length) continue
    const { error: e } = await supabase.from('ksef_imported_invoices').update(update).eq('id', inv.id)
    if (!e) linked++
  }
  return { checked: invs?.length ?? 0, linked }
}

export interface LeaseDetail extends Lease {
  invoices: (Omit<LeaseInvoiceRow, 'parsed'> & {
    kind: string
    number: number | null
    capital: number | null
    interest: number | null
    description: string
  })[]
  progress: ReturnType<typeof leaseProgress>
  tax: ReturnType<typeof leaseTax>
  document: { id: string; file_name: string | null; file_url: string | null } | null
  vehicle: { id: string; registration: string; make: string | null; model: string | null } | null
  asset: { id: string; name: string } | null
  files: {
    id: string
    file_name: string | null
    file_url: string | null
    lease_doc_type: string | null
    created_at: string
    source: string | null
  }[]
}

export async function loadLeases(
  by: { companyId: string } | { vehicleId: string },
  year: string,
  today = todayInPoland(),
): Promise<LeaseDetail[]> {
  const supabase = createServiceRoleClient()
  let q = supabase.from('leases').select('*, vehicles(id, registration, make, model), fixed_assets(id, name)')
  q = 'vehicleId' in by ? q.eq('vehicle_id', by.vehicleId) : q.eq('company_id', by.companyId)
  const { data: leases, error } = await q
    .order('bought_out_at', { ascending: true, nullsFirst: true })
    .order('start_date', { ascending: false, nullsFirst: false })
  if (error) throw new Error(error.message)
  if (!leases?.length) return []
  const ids = leases.map(l => l.id)
  const docIds = leases.map(l => l.document_id).filter(Boolean) as string[]
  const [inv, docs, files] = await Promise.all([
    rowsIn(ids, part =>
      supabase
        .from('ksef_imported_invoices')
        .select('id, lease_id, invoice_number, issue_date, net_amount, gross_amount, payment_status, xml_content')
        .in('lease_id', part)
        .order('issue_date', { ascending: false }),
    ),
    rowsIn(docIds, part => supabase.from('documents').select('id, file_name, file_url').in('id', part)),
    // Pliki przy umowie (097-pliki-leasingu.sql); bez kolumny lease_id — pusta lista
    rowsIn(ids, part =>
      supabase
        .from('documents')
        .select('id, file_name, file_url, lease_doc_type, created_at, source, lease_id')
        .in('lease_id', part)
        .order('created_at', { ascending: false }),
    ),
  ])
  const yearForTax = /^\d{4}$/.test(year) ? year : today.slice(0, 4)
  return (leases as (Lease & { vehicles: LeaseDetail['vehicle']; fixed_assets: LeaseDetail['asset'] })[]).map(
    ({ vehicles, fixed_assets, ...l }) => {
      const rows: LeaseInvoiceRow[] = (inv.data ?? [])
        .filter(i => i.lease_id === l.id)
        .map(i => ({
          id: i.id,
          invoice_number: i.invoice_number,
          issue_date: i.issue_date,
          net_amount: i.net_amount,
          gross_amount: i.gross_amount,
          payment_status: i.payment_status,
          parsed: parseLeaseInvoice(i.xml_content as string | null),
        }))
      return {
        ...l,
        invoices: rows.map(({ parsed, ...r }) => ({
          ...r,
          kind: parsed.kind,
          number: parsed.number,
          capital: parsed.capital,
          interest: parsed.interest,
          description: parsed.text.split(' | ')[0] ?? '',
        })),
        progress: leaseProgress(l, rows, today),
        tax: leaseTax(l, rows, yearForTax),
        document: (docs.data ?? []).find(d => d.id === l.document_id) ?? null,
        vehicle: vehicles ?? null,
        asset: fixed_assets ?? null,
        files: [
          ...(files.data ?? []).filter(f => f.lease_id === l.id).map(({ lease_id: _x, ...f }) => f),
          // Plik umowy dodany przed 097 (tylko document_id)
          ...((docs.data ?? []) as { id: string; file_name: string | null; file_url: string | null }[])
            .filter(d => d.id === l.document_id && !(files.data ?? []).some(f => f.id === d.id))
            .map(d => ({ ...d, lease_doc_type: 'contract', created_at: l.created_at ?? '', source: null })),
        ],
      }
    },
  )
}

const pl = (iso: string) => iso.split('-').reverse().join('.')

/** Cron: nowe faktury leasingowe → umowy, oraz przypomnienie 30 dni przed końcem umowy (wykup / zwrot auta). */
export async function runLeaseJobs(deadline?: number, today = todayInPoland()) {
  const supabase = createServiceRoleClient()
  const all = (await fetchAllByKey((after, size) => {
    const q = supabase
      .from('leases')
      .select('*, vehicles(registration, make, model, archived_at)')
      .is('bought_out_at', null)
      .order('id')
      .limit(size)
    return after ? q.gt('id', after) : q
  }, 'id')) as unknown as (Lease & {
    vehicles: { registration: string; make: string | null; model: string | null; archived_at: string | null } | null
  })[]
  const out = { leases: all.length, linked: 0, reminded: 0 }
  for (const companyId of new Set(all.map(l => l.company_id))) {
    if (outOfTime(deadline, 'faktury leasingowe (firmy)', 1)) continue
    const r = await linkLeaseInvoices(companyId).catch(() => null)
    out.linked += r?.linked ?? 0
  }
  const baseUrl = (process.env.NEXT_PUBLIC_APP_URL || 'https://mojasuperksiegowa.pl').replace(/\/$/, '')
  for (const [i, l] of all.entries()) {
    if (outOfTime(deadline, 'leasingi', all.length - i)) break
    if (l.end_reminder_sent_at) continue
    const end = leaseEndDate(l)
    if (!end) continue
    const d = daysBetween(today, end)
    if (d < 0 || d > 30) continue
    const reg = l.vehicles ? formatRegistration(l.vehicles.registration) : ''
    const what = l.vehicles
      ? `auto ${[reg, l.vehicles.make, l.vehicles.model].filter(Boolean).join(' ')}`
      : l.subject_name || 'przedmiot leasingu'
    const link = l.vehicle_id ? `/client/vehicles/${l.vehicle_id}` : '/client/leases'
    const buyout =
      l.buyout_net !== null && l.buyout_net !== undefined
        ? ` Wykup wg umowy: ${Number(l.buyout_net).toLocaleString('uk-UA', { minimumFractionDigits: 2 })} грн netto.`
        : ''
    const title = `Leasing ${l.vehicles ? `auta ${reg}` : l.subject_name ? `„${l.subject_name}”` : l.lessor_name} kończy się ${pl(end)}`
    const body = `Umowa leasingu ${l.contract_number ? `nr ${l.contract_number} ` : ''}(${l.lessor_name}) na ${what} kończy się ${pl(end)}, za ${d} dni.${buyout} Zdecyduj o wykupie (na firmę czy prywatnie) albo zwrocie i ustal to z księgową. Po wykupie oznacz umowę jako wykupioną w „Leasingi”.`
    const { error: e } = await supabase.from('client_notifications').insert({
      company_id: l.company_id,
      title,
      body,
      type: 'vehicle_reminder', // typ dozwolony przez client_notifications_type_check
      status: 'unread',
      metadata: { vehicle_id: l.vehicle_id, lease_id: l.id, kind: 'lease_end', link },
    })
    if (e) continue
    await supabase.from('leases').update({ end_reminder_sent_at: new Date().toISOString() }).eq('id', l.id)
    out.reminded++
    if (emailConfigured()) {
      const to = await fleetEmails(l.company_id)
      if (to.length)
        await sendEmail({
          to,
          subject: title,
          text: body,
          html: notificationEmailHtml(title, body, {
            label: 'Zobacz umowę',
            url: withCompany(`${baseUrl}${link}`, l.company_id),
          }),
        }).catch(() => null)
    }
  }
  return out
}
