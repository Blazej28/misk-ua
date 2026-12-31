import { NextResponse } from 'next/server'
import { apiError } from '@/lib/http/api-errors'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { getCompanyModules } from '@/lib/modules/server'
import { faToPreview } from '@/lib/ksef/fa-preview'
import { ksefVerificationUrl, parseFaXml } from '@/lib/ksef/fa-xml'
import { allRows } from '@/lib/supabase/fetch-all'
import { publicInvoicePayload } from './public-invoice'
import { requireWriter, writerClientNip, writerProjects, type WriterRow } from './site-protocols-server'
import { invoiceScope, limitToAssigned, mergeClientInvoices, type ClientInvoice } from './writer-invoices-core'

/**
 * Faktury wystawione zleceniodawcy protokolanta (ten sam NIP nabywcy co w zaproszeniu): z MiSK i pobrane z KSeF.
 * Tylko gdy firma włączyła mu „Wystawione faktury”: z przypisanych projektów albo wszystkie – domyślnie nic.
 */

const notFound = () => apiError(404, 'invoice_not_found')
const nipVariants = (nip: string) => [nip, `PL${nip}`]

/** Opis (nazwy pozycji) i rodzaj faktury z treści XML – rodzaj bywa pusty w starszych importach. */
function readKsef(xml: unknown): { title: string | null; kind: string } {
  try {
    const fa = xml ? parseFaXml(String(xml)) : null
    return {
      title:
        fa?.lines
          .map(l => l.name)
          .filter(Boolean)
          .join('; ') || null,
      kind: fa?.kind ?? '',
    }
  } catch {
    return { title: null, kind: '' }
  }
}

/** Lista faktur zleceniodawcy (najnowsze pierwsze), bez szkiców, anulowanych i pro form. */
export async function clientInvoicesFor(writer: WriterRow): Promise<ClientInvoice[]> {
  const nip = writerClientNip(writer.defaults)
  const scope = invoiceScope(writer.defaults)
  if (!nip || !scope) return []
  const supabase = createServiceRoleClient()
  const [sales, ksef, projects] = await Promise.all([
    allRows(
      supabase
        .from('sales_invoices')
        .select(
          'id, number, kind, issue_date, net_total, currency, ksef_number, project_id, sales_invoice_items(name, position, is_before)',
        )
        .eq('company_id', writer.company_id)
        .eq('status', 'issued')
        .neq('kind', 'PRO')
        .in('buyer_nip', nipVariants(nip)),
    ),
    allRows(
      supabase
        .from('ksef_imported_invoices')
        .select(
          'id, invoice_number, invoice_type, issue_date, net_amount, currency, ksef_number, project_id, misk_sales_invoice_id, xml_content',
        )
        .eq('company_id', writer.company_id)
        .eq('subject_type', 'Subject1')
        .not('review_status', 'in', '(hidden,rejected)')
        .in('buyer_nip', nipVariants(nip)),
    ),
    writerProjects([writer.id]),
  ])
  if (sales.error) throw new Error(sales.error.message)
  if (ksef.error) throw new Error(ksef.error.message)
  const all = mergeClientInvoices(
    ((sales.data ?? []) as unknown as Record<string, unknown>[]).map(s => ({
      id: s.id as string,
      number: s.number as string | null,
      ksef_number: s.ksef_number as string | null,
      issue_date: s.issue_date as string | null,
      net_total: Number(s.net_total ?? 0),
      currency: (s.currency as string | null) ?? 'UAH',
      correction: String(s.kind ?? '').startsWith('KOR'),
      project_id: s.project_id as string | null,
      title:
        ((s.sales_invoice_items ?? []) as { name: string; position: number; is_before: boolean }[])
          .filter(i => !i.is_before)
          .sort((a, b) => a.position - b.position)
          .map(i => i.name)
          .join('; ') || null,
    })),
    ((ksef.data ?? []) as unknown as Record<string, unknown>[]).map(k => {
      const xml = readKsef(k.xml_content)
      return {
        id: k.id as string,
        number: k.invoice_number as string | null,
        ksef_number: k.ksef_number as string | null,
        issue_date: k.issue_date as string | null,
        net_total: Number(k.net_amount ?? 0),
        currency: (k.currency as string | null) ?? 'UAH',
        correction: String(k.invoice_type || xml.kind)
          .toUpperCase()
          .startsWith('KOR'),
        project_id: k.project_id as string | null,
        title: xml.title,
        misk_id: k.misk_sales_invoice_id as string | null,
      }
    }),
    // Projekt pokazujemy tylko wtedy, gdy protokolant i tak go widzi
    new Map((projects.get(writer.id) ?? []).map(p => [p.id, p.name])),
  )
  if (scope === 'all') return all
  const [assigned, own] = await Promise.all([
    supabase.from('protocol_writer_projects').select('project_id').eq('writer_id', writer.id),
    allRows(supabase.from('site_protocols').select('id, invoice_id, ksef_invoice_id').eq('writer_id', writer.id)),
  ])
  if (assigned.error) throw new Error(assigned.error.message)
  if (own.error) throw new Error(own.error.message)
  return limitToAssigned(
    all,
    new Set((assigned.data ?? []).map(r => r.project_id as string)),
    new Set((own.data ?? []).flatMap(r => [r.invoice_id, r.ksef_invoice_id]).filter((x): x is string => !!x)),
  )
}

/** Podgląd faktury (dane do InvoicePreview) – z MiSK albo z XML pobranego z KSeF. */
export async function invoicePayload(
  ref: { id: string; from_ksef: boolean },
  companyId: string,
  origin: string,
): Promise<{ payload: Record<string, unknown> } | { error: NextResponse }> {
  const supabase = createServiceRoleClient()
  if (!ref.from_ksef) {
    const { data: inv } = await supabase.from('sales_invoices').select('*').eq('id', ref.id).maybeSingle()
    if (!inv || !['issued', 'paid'].includes(inv.status) || inv.company_id !== companyId)
      return { error: NextResponse.json({ error: 'Faktura nie jest jeszcze wystawiona' }, { status: 404 }) }
    return {
      payload: await publicInvoicePayload(inv as Record<string, unknown> & { id: string; company_id: string }, origin),
    }
  }
  const { data: k } = await supabase.from('ksef_imported_invoices').select('*').eq('id', ref.id).maybeSingle()
  if (!k || k.company_id !== companyId || k.subject_type !== 'Subject1' || !k.xml_content) return { error: notFound() }
  let fa: ReturnType<typeof parseFaXml> | null = null
  try {
    fa = parseFaXml(String(k.xml_content))
  } catch {
    fa = null
  }
  if (!fa) return { error: NextResponse.json({ error: 'Nie udało się odczytać faktury z KSeF' }, { status: 422 }) }
  const [{ data: st }, modules] = await Promise.all([
    supabase.from('invoice_settings').select('logo_data').eq('company_id', companyId).maybeSingle(),
    getCompanyModules(companyId),
  ])
  const preview = faToPreview(fa, {
    id: k.id as string,
    company_id: companyId,
    ksef_number: k.ksef_number as string | null,
    invoice_number: k.invoice_number as string | null,
    issue_date: k.issue_date as string | null,
    payment_status: k.payment_status as string | null,
    paid_amount: k.paid_amount as number | null,
    ksef_qr_url: ksefVerificationUrl(
      k.seller_nip as string | null,
      fa.issueDate ?? (k.issue_date as string | null),
      k.invoice_hash as string | null,
    ),
    seller_logo: (st?.logo_data as string | null | undefined) ?? null,
  })
  return { payload: { ...preview, app_footer: modules.app_footer } }
}

/**
 * Jedna faktura dla zalogowanego protokolanta: dokładnie te, które ma na liście. 404 dla każdej innej
 * (cudzy NIP, inny projekt, inna firma, szkic, wyłączony podgląd) – bez zdradzania, że istnieje.
 */
export async function requireClientInvoice(
  id: string,
): Promise<{ writer: WriterRow; from_ksef: boolean } | { error: NextResponse }> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return { error: notFound() }
  const supabase = createServiceRoleClient()
  const { data: s } = await supabase.from('sales_invoices').select('company_id').eq('id', id).maybeSingle()
  const { data: k } = s
    ? { data: null }
    : await supabase.from('ksef_imported_invoices').select('company_id').eq('id', id).maybeSingle()
  const row = s ?? k
  if (!row) return { error: notFound() }
  const w = await requireWriter(row.company_id as string)
  if ('error' in w) return { error: w.error.status === 401 ? w.error : notFound() }
  if (!(await clientInvoicesFor(w.writer)).some(r => r.id === id)) return { error: notFound() }
  return { writer: w.writer, from_ksef: !s }
}
